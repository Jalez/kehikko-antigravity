import { expect } from 'bun:test'
import { agentMessageSchema } from 'kehikot-module-protocol'
import { ID } from '../ids.ts'
import { tidy } from '../recordModel.ts'
import { change } from '../recordStorage.ts'
import { randomUUID } from 'node:crypto'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'

import type { PlacesWorld } from 'kehikot-agent-kit/behaviour/places-steps'

import { answer, type Listing } from '../doors.ts'
import { here, type HereNeeds } from '../here.ts'
import { placeEntryFor, Runs, TICKET, headless } from '../live.ts'
import { placeKey } from '../place.ts'
import { PROGRAM, brainDir, learnTitle, recordFile, transcriptOf, type Active, type Program } from '../program.ts'
import { assign, homeOf, born, follow, byToken, passToken, flushRecord, markSession, readPlaces } from '../record.ts'
import { decide } from '../src/view/places.ts'

/**
 * The world of one scenario of `one-conversation.feature`: the real module — its doors (`answer`), its record, its
 * `/kehikot-here` (`here`), its listing and what its page decides to open — with the stand-in `agy`
 * (`test/stand-in/agy`) on PATH and a temporary project. A conversation's record in Antigravity's own folder is
 * written where the program writes it (`brain/<id>/.system_generated/logs/transcript.jsonl`), as it does once a conversation is
 * spoken to. Conversations are named by title in the sentences; this keeps which id each title is.
 *
 * What starts a run is what `startTask` writes once Root's start reached the host door (`born` with the task), and a
 * turn's end is what the module's hooks write (`markSession`: the state and the working mark).
 */

const KEHIKKO = { key: 'k1a2b3c4' }

export class AntigravityWorld implements PlacesWorld {
  readonly program = 'Antigravity'
  answer: { outcome: string; words: string } | null = null
  opened?: string
  private readonly made: string[] = []
  private readonly ids = new Map<string, string>()
  private readonly undo: (() => void)[] = []
  private n = 0
  readonly project: string
  private readonly runs: Runs

  constructor() {
    this.project = this.dir('project')
    /* The stand-in `agy` on PATH, in a folder of its own, so the module finds a program. */
    const bin = this.dir('bin')
    for (const name of ['agy', 'agy.ts']) {
      copyFileSync(join(import.meta.dir, '..', 'test', 'stand-in', name), join(bin, name))
      chmodSync(join(bin, name), 0o755)
    }
    const path = process.env.PATH
    process.env.PATH = `${bin}${delimiter}${path ?? ''}`
    this.undo.push(() => {
      process.env.PATH = path
    })
    const program: Program = { ...PROGRAM, active: async () => ({ known: true, active: this.running }) }
    this.runs = new Runs({ program, spawn: () => { throw new Error('nothing is started here') }, screen: headless, every: null, watchEvery: null })
    this.program_ = program
  }

  private readonly running: Active[] = []
  private readonly program_: Program

  private dir(what: string): string {
    const one = realpathSync(mkdtempSync(join(tmpdir(), `kehikko-antigravity-behaviour-${what}-`)))
    this.made.push(one)
    return one
  }

  private place(space: string) {
    const id = space.toLowerCase()
    return { epic: id, parts: [] as string[], kehikko: KEHIKKO, kehikkoName: 'Development' }
  }

  private key(space: string): string {
    return placeKey(this.place(space))
  }

  /** A new conversation's id, with its transcript where Antigravity keeps one (`brain/<id>/…`): it has been spoken to. */
  conversation(title: string): string {
    this.n += 1
    /* A fresh id each time: the module's runs live as long as the test process, so an id an earlier scenario used
       would still name that scenario's run (and its title) here. */
    const id = randomUUID()
    this.ids.set(title, id)
    /* The title its status line gave it (`conversation_title`): all the CLI says of a conversation's name. */
    learnTitle(id, title)
    const file = transcriptOf(id)
    /* Its transcript is Antigravity's, under the test's home: removed with the scenario. */
    this.made.push(brainDir(id))
    mkdirSync(dirname(file), { recursive: true })
    const at = new Date(Date.now() - (100 - this.n) * 60_000).toISOString()
    writeFileSync(
      file,
      `${JSON.stringify({ type: 'user', conversationId: id, cwd: this.project, timestamp: at, content: title })}\n`,
    )
    return id
  }

  private id(title: string): string {
    const id = this.ids.get(title)
    if (!id) throw new Error(`no conversation is called ${JSON.stringify(title)} here`)
    return id
  }

  private title(id: string | null): string {
    if (id === null) return 'a new conversation'
    for (const [title, one] of this.ids) if (one === id) return title
    return id
  }

  private must<T>(written: { ok: true; value?: T } | { ok: false; error: string }): void {
    if (!written.ok) throw new Error(written.error)
  }

  async personStarts(space: string, title: string): Promise<void> {
    this.must(born(this.project, this.place(space), this.conversation(title), null, { label: title }))
  }

  async rootStartsRun(space: string, title: string): Promise<void> {
    const id = this.conversation(title)
    if (born(this.project, this.place(space), id, null, { label: title, title, task: true }).ok) throw new Error('Second attachment accepted')
    this.legacy(space, title, true)
  }

  async connectsHere(space: string, title: string): Promise<void> {
    const id = this.conversation(title)
    this.running.push({ session: id, kind: 'interactive', called: 'interactive', handle: null, pid: 4000 + this.n, cwd: this.project, startedAt: 1, name: title })
    const page = `page-${this.n}-behaviour`
    this.runs.feeds(page)
    this.runs.show(page, { projectPath: this.project, key: this.key(space), place: this.place(space), onScreen: true })
    const needs: HereNeeds = {
      program: this.program_,
      showingIn: (path) => this.runs.showingIn(path),
      knownProjects: () => [this.project],
      hostHas: async (folder) => folder === this.project,
      told: (path, assigned) => this.runs.told(path, assigned),
    }
    const said = await here(id, '', needs)
    if (this.listedNow(space).includes(id) || !said.includes('attached conversation')) throw new Error(`Unexpected connection result: ${said}`)
    this.legacy(space, title, false)
    this.running.splice(this.running.findIndex((one) => one.session === id), 1)
  }

  // Simulate records left by releases which allowed two conversations.
  private legacy(space: string, title: string, task: boolean): void {
    this.must(change(this.project, (places) => {
      const key = this.key(space)
      const id = this.id(title)
      places.places[key]!.sessions.push(id)
      places.sessions[id] = { added: new Date().toISOString(), lastActive: null, label: title, home: key, ...(task ? { task: true as const } : {}) }
    }))
  }

  private onDisk() {
    return tidy(JSON.parse(readFileSync(join(this.project, '.kehikot', 'antigravity', 'places.json'), 'utf8')))
  }

  async handoff(from: string, to: string, space: string): Promise<void> {
    const old = this.id(from)
    const next = this.conversation(to)
    const token = 'session-change-test-key-123456'
    this.must(markSession(this.project, old, (entry) => {
      entry.token = token
      entry.turned = true
      return true
    }))
    const pending = { id: 'aabbaabb', at: 2, text: 'Proceed?', choices: ['Yes', 'No'] }
    const closed = { ...pending, id: '11111111', at: 1, closed: { kind: 'cancelled' as const, at: 3 } }
    const legacy = { at: 4, text: 'Where?', choices: ['Main', 'Release'] }
    this.must(change(this.project, places => {
      places.sessions[old]!.decisions = [closed, pending]
      places.sessions[next] = { added: '', label: to, lastActive: null, decision: legacy }
    }, true))
    this.must(follow(this.project, old, next, { label: to }))
    // Read through the restart parser synchronously, before held writes can flush.
    const disk = this.onDisk()
    expect(disk.sessions[next]?.decisions).toEqual([closed, pending, { ...legacy, id: 'legacy-4' }])
    expect(disk.sessions[old]?.decisions).toBeUndefined()
    expect(disk.sessions[old]?.decision).toBeUndefined()
    const key = this.key(space)
    if (homeOf(disk, old) || homeOf(disk, next) !== key || disk.places[key]?.own !== next ||
        disk.places[key]?.current !== next || byToken(disk, token)?.id !== next ||
        !disk.sessions[old]?.turned || !placeEntryFor(disk, next) || placeEntryFor(disk, old)) {
      throw new Error('Continuation did not commit the new owner, token and preserved history together')
    }
  }

  async switchOnly(from: string, to: string): Promise<void> {
    const old = this.id(from)
    const next = this.id(to)
    const token = 'session-change-test-key-123456'
    this.must(change(this.project, (places) => { places.sessions[old]!.token = token }, true))
    const program: Program = {
      ...this.program_,
      supports: async (file) => ({ ...await this.program_.supports(file), backgrounds: false, lists: true, plugins: false, configures: false }),
    }
    const runs = new Runs({
      program, screen: headless, every: null, watchEvery: null, meterEvery: null,
      host: null, doors: async () => [], place: async () => null, configBase: this.dir('config'),
      spawn: () => ({ pid: 0, write() {}, resize() {}, kill() {}, onData() {}, onExit() {} }),
    })
    const seen: string[] = []
    const run = await runs.open({ what: 'session', projectPath: this.project, place: this.place('Auth'), session: old, cols: 120, rows: 40 },
      { say(message) { if (typeof message.session === 'string') seen.push(message.session) }, output() {}, close() {} })
    if ('code' in run) throw new Error(run.why)
    // Supply the fake process's token without installing a terminal configuration.
    run.token = token
    const owns = () => runs.deliverySessions().some((one) => one.own && one.token === token)
    if (!owns()) throw new Error('Original session did not own delivery')
    const switchTo = async (id: string) => {
      this.running.splice(0, this.running.length, { session: id, kind: 'interactive', called: 'interactive', handle: null, pid: run.pty.pid, cwd: this.project, startedAt: 1, name: to })
      await runs.track(run)
      if (run.settled !== old || runs.sessionOf(old) !== old || (id !== old && (runs.find(id) === run || seen.includes(id)))) {
        throw new Error('A terminal switch changed the original viewer or session address')
      }
    }
    const question = { id: 'deadbeef', text: 'Proceed?', at: 5, choices: ['Yes', 'No'] }
    this.must(change(this.project, places => { places.sessions[old]!.decisions = [question] }, true))
    const reply = agentMessageSchema.parse({
      id: 1, at: new Date().toISOString(), from: { module: 'kehikot.inbox', name: 'Inbox', person: true, session: null, place: { epic: null, kehikko: null } },
      to: { session: { module: ID, session: old } }, answers: question.text, answerItem: { module: ID, id: old + ':decision:deadbeef' }, body: 'Yes',
    })
    const extra = this.conversation('Unassigned')
    for (const id of [next, extra]) {
      await switchTo(id)
      expect(runs.sessionOf(run.id)).toBe(run.id)
      expect(runs.sessionOf(id)).toBe(id)
      expect(runs.startedOf(token)).toBeNull()
      const guarded = await runs.guard(id, token, { toolCall: { name: 'run_command', args: { CommandLine: 'bun test' } } }, false)
      expect(guarded).toMatchObject({ decision: 'deny' })
      expect(runs.tellFinished(token, 'needs-decision', 'Foreign?')).toBeNull()
      expect(runs.tellAdopted(token, 'needs-decision', 'Foreign?')).toBeNull()
      expect(runs.tellVouched(token, 'needs-decision', 'Foreign?', { project: this.project, conversation: old })).toBeNull()
      await runs.context('PreInvocation', old, token, 'cancel deadbeef')
      runs.received(token, [reply])
      expect(runs.deliver(old, 'Yes', [reply])).toBe(false)
      const read = readPlaces(this.project)
      if (!read.ok) throw new Error(read.error)
      expect(read.value.sessions[old]?.decisions).toEqual([question])
      expect(read.value.sessions[id]?.decisions).toBeUndefined()
      if (owns() || (await runs.recordedPlace(token, this.project)).place ||
          byToken(this.onDisk(), token)?.id !== old) throw new Error('Switched terminal inherited authority')
    }
    await switchTo(old)
    if (!owns()) throw new Error('Returning to the original conversation did not restore delivery')
    this.must(assign(this.project, this.place('Auth'), extra, { own: true, replace: [old] }))
    if (owns()) throw new Error('Replaced chat kept delivery')
    this.must(assign(this.project, this.place('Auth'), old, { own: true, replace: [extra] }))
  }

  async conflictingHandoff(from: string, to: string): Promise<void> {
    const old = this.id(from)
    const next = this.id(to)
    const token = 'session-change-test-key-123456'
    const program: Program = { ...this.program_, topOf: async () => ({ id: next }) }
    const runs = new Runs({ program, spawn: () => { throw new Error('unexpected spawn') }, screen: headless, every: null, watchEvery: null })
    runs.know(this.project)
    await runs.recovered(this.project)
    this.must(change(this.project, (places) => { places.sessions[old]!.token = token }, true))
    const before = JSON.stringify(this.onDisk())
    const folder = join(this.project, '.kehikot', 'antigravity')
    const unassigned = this.conversation('Not yet attached')
    chmodSync(folder, 0o500)
    try {
      if (follow(this.project, old, unassigned).ok || JSON.stringify(this.onDisk()) !== before) throw new Error('Failed handoff changed the record')
    } finally {
      chmodSync(folder, 0o700)
    }
    if (follow(this.project, old, next).ok) throw new Error('Cross-space continuation accepted')
    const passed = passToken(this.project, old, next)
    if ((passed.ok && byToken(passed.value, token)?.id !== old) || JSON.stringify(this.onDisk()) !== before) {
      throw new Error('A cross-space switch moved the original token')
    }
    const seen: string[] = []
    const result = await runs.open({ what: 'session', projectPath: this.project, place: this.place('Auth'), session: old, cols: 120, rows: 40 },
      { say(message) { if (typeof message.session === 'string') seen.push(message.session) }, output() {}, close() {} })
    if (!('code' in result) || seen.includes(next) || JSON.stringify(this.onDisk()) !== before) throw new Error('Refused continuation reached the viewer')
  }

  async failedStart(space: string): Promise<void> {
    const blocked = this.dir('blocked')
    writeFileSync(join(blocked, '.kehikot'), 'not a directory')
    if (assign(blocked, this.place(space), this.id('Plan the login')).ok) throw new Error('Assigned through a blocked record path')
    const replacement = assign(blocked, this.place(space), this.id('Plan the login'), { own: true, replace: [] })
    if (replacement.ok || readPlaces(blocked).ok) throw new Error('Blocked path looked like a free space')
    const project = this.dir('fresh')
    const place = this.place(space)
    const folder = join(project, '.kehikot', 'antigravity')
    mkdirSync(folder, { recursive: true })
    const key = this.key(space)
    const file = join(folder, 'places.json')
    const program: Program = {
      ...this.program_,
      settled: async () => null,
      supports: async (file) => ({ ...await this.program_.supports(file), backgrounds: false, tells: false, plugins: false, configures: false }),
    }
    const calls: boolean[] = []
    const runs = new Runs({ program, spawn: () => {
      calls.push(Boolean(JSON.parse(readFileSync(file, 'utf8')).starting?.[key]?.handle))
      throw new Error('simulated spawn failure')
    }, screen: headless, every: null, watchEvery: null })
    const open = (projectPath = project) => runs.open({ what: 'session', projectPath, place, session: null, cols: 120, rows: 40 }, { say() {}, output() {}, close() {} })
    if (!('code' in await open(blocked)) || calls.length || readFileSync(join(blocked, '.kehikot'), 'utf8') !== 'not a directory') {
      throw new Error('Blocked record path allowed a launch or changed the file')
    }
    chmodSync(folder, 0o500)
    try {
      const first = await open()
      if (!('code' in first) || calls.length || !first.why.includes('save')) throw new Error('A failed write must refuse the start before spawn')
    } finally {
      chmodSync(folder, 0o700)
    }
    await Promise.all([open(), open()])
    if (JSON.stringify(calls) !== '[true]') throw new Error(`Expected one reserved launch, got ${JSON.stringify(calls)}`)
    if (JSON.parse(readFileSync(file, 'utf8')).starting?.[key]) throw new Error('Failed spawn left a reservation')
    await open()
    if (JSON.stringify(calls) !== '[true,true]') throw new Error('Failed launch prevented a retry')
  }

  async staleDetach(space: string): Promise<void> {
    const id = this.listedNow(space)[0]!
    this.must(assign(this.project, this.place('Elsewhere'), id, { own: true }))
    const result = await answer('POST', '/api/detach', new URLSearchParams(), { projectPath: this.project, key: this.key(space), session: id }, TICKET)
    if ((result.body as { ok: boolean }).ok) throw new Error('Historical listing disconnected the current owner')
    const read = readPlaces(this.project)
    if (!read.ok || homeOf(read.value, id) !== this.key('Elsewhere') || !placeEntryFor(read.value, id)) throw new Error('Lost current attachment')
  }

  async scopedReplacement(space: string): Promise<void> {
    const historical = this.conversation('Legacy')
    const key = this.key(space)
    const other = this.key('Elsewhere')
    const old = this.listedNow(space)[0]!
    this.must(change(this.project, (places) => {
      places.sessions[historical] = { added: new Date().toISOString(), lastActive: null, label: 'Legacy' }
      places.places[key]!.sessions.push(historical)
      places.places[other] = { ...this.place('Elsewhere'), kehikko: null, sessions: [historical], current: historical }
    }))
    const before = await this.listing(space)
    if (before.attached?.length !== 1 || before.attached[0] !== old) throw new Error('Legacy history counted as attached')
    const id = this.conversation('New owner')
    const place = this.place(space)
    if (assign(this.project, place, id, { own: true, replace: [old, historical] }).ok) throw new Error('Cross-space replacement accepted')
    this.must(assign(this.project, place, id, { own: true, replace: [old] }))
    const read = readPlaces(this.project)
    if (!read.ok) throw new Error(read.error)
    const record = read.value
    if (record.sessions[historical]?.detached || !record.places[other]?.sessions.includes(historical) ||
        !record.places[key]?.sessions.includes(historical) || homeOf(record, historical) || placeEntryFor(record, historical) ||
        placeEntryFor(record, old) || !placeEntryFor(record, id)) throw new Error('Unsafe historical membership after replacement')
  }

  async reopenTogether(space: string): Promise<void> {
    const attempts: string[] = []
    const program: Program = {
      ...this.program_,
      settled: async (_project, id) => {
        attempts.push(id)
        return null // The saved transcript is unavailable on this machine.
      },
    }
    const runs = new Runs({ program, spawn: () => { throw new Error('unexpected spawn') }, screen: headless, every: null, watchEvery: null })
    const open = (key: string) => runs.open({
      what: 'session', projectPath: this.project, session: null, cols: 120, rows: 40,
      place: { ...this.place(space), kehikko: { key } },
    }, { say() {}, output() {}, close() {} })
    const expected = this.listedNow(space)[0]
    const results = await Promise.all([open('k1a2b3c4'), open('k9a8b7c6')])
    if (attempts.length !== 1 || attempts[0] !== expected || !results.every((result) => 'code' in result)) {
      throw new Error(`Expected one resume and no fallback, got ${JSON.stringify(attempts)} for ${expected}`)
    }
    await open('k9a8b7c6')
    if (attempts.at(1) !== expected) throw new Error('A failed start must allow a retry by the same id')
  }

  async choose(space: string, title: string): Promise<void> {
    const replace = (await this.listing(space)).attached
    if (replace?.length !== 2) throw new Error('Expected both full ids')
    const assign = async (session: string) => {
      const result = await answer('POST', '/api/assign', new URLSearchParams(), { projectPath: this.project, key: this.key(space), session, own: true, replace }, TICKET)
      return (result.body as { ok: boolean }).ok
    }
    const id = this.id(title)
    const other = replace.find((one) => one !== id)!
    if (!await assign(id) || await assign(other)) throw new Error('The confirmed selection must only succeed once')
    const read = readPlaces(this.project)
    if (!read.ok || !read.value.sessions[other]?.detached || read.value.sessions[other]?.home) throw new Error('Old owner still attached')
  }

  private listedNow(space: string): string[] {
    const read = readPlaces(this.project)
    if (!read.ok) throw new Error(read.error)
    return read.value.places[this.key(space)]?.sessions ?? []
  }

  async leftAsLastOpen(space: string, title: string): Promise<void> {
    /* The file as a release before this one wrote it: the conversation the place last had open, named as such. */
    const file = join(this.project, '.kehikot', 'antigravity', 'places.json')
    const raw = JSON.parse(readFileSync(file, 'utf8')) as { places: Record<string, { current?: string }> }
    raw.places[this.key(space)]!.current = this.id(title)
    writeFileSync(file, JSON.stringify(raw, null, 2))
  }

  async turnEnds(title: string, how: 'done' | 'needs-you'): Promise<void> {
    this.must(
      markSession(this.project, this.id(title), (entry) => {
        entry.stated = { state: how === 'done' ? 'finished' : 'needs-you', since: Date.now() }
        delete entry.working
        entry.turned = true
        return true
      }),
    )
  }

  async works(title: string): Promise<void> {
    this.must(
      markSession(this.project, this.id(title), (entry) => {
        entry.stated = { state: 'working', since: Date.now() }
        entry.working = new Date().toISOString()
        return true
      }),
    )
  }

  async recordWritten(): Promise<void> {
    /* Any write: the module looks at a conversation and finds nothing new to say. */
    const [first] = this.ids.values()
    this.must(markSession(this.project, first!, () => false))
  }

  private async listing(space: string): Promise<Listing> {
    const query = new URLSearchParams({ projectPath: this.project, key: this.key(space) })
    const said = await answer('GET', '/api/place', query, null, TICKET)
    if (!said) throw new Error('the module does not answer /api/place')
    const body = said.body as Listing & { ok: boolean; error?: string }
    if (!body.ok) throw new Error(body.error ?? 'the listing failed')
    return body
  }

  async opens(space: string): Promise<string> {
    const listing = await this.listing(space)
    const step = decide(listing)
    if (listing.attached && listing.attached.length > 1 && step.do === 'open' && !step.session) return 'Choose a conversation'
    if (step.do !== 'open') throw new Error(`the place would ${step.do} the program, not open a conversation`)
    return this.title(step.session)
  }

  async listed(space: string): Promise<string[]> {
    const listing = await this.listing(space)
    const ids = listing.sessions.map((one) => one.id)
    const own = listing.own && ids.includes(listing.own) ? [listing.own] : []
    return [...own, ...ids.filter((id) => id !== listing.own)].map((id) => this.title(id))
  }

  async othersItems(): Promise<{ label: string; detail: string }[]> {
    /* The module's own Inbox lines, once it has asked the program what it calls the conversations they name. */
    return (await this.runs.inboxOf(this.project))
      .filter((row) => row.id.startsWith('others-here:'))
      .map((row) => ({ label: row.label, detail: row.detail }))
  }


  async deletes(space: string, title: string, confirm: boolean): Promise<{ outcome: string; words: string }> {
    const said = await answer('POST', '/api/delete-other', new URLSearchParams(), { projectPath: this.project, key: this.key(space), session: this.id(title), confirm }, TICKET)
    if (!said) throw new Error('the module does not answer /api/delete-other')
    const body = said.body as { outcome: string; lost?: string; said?: string; why?: string; error?: string }
    if (!body.outcome) throw new Error(body.error ?? 'Delete answered nothing')
    return { outcome: body.outcome, words: body.lost ?? body.said ?? body.why ?? '' }
  }

  async programHas(title: string): Promise<boolean> {
    return (await recordFile(this.project, this.id(title))) !== null
  }

  async end(): Promise<void> {
    await flushRecord()
    for (const one of this.undo.reverse()) one()
    for (const one of this.made) if (existsSync(one)) rmSync(one, { recursive: true, force: true })
  }
}
