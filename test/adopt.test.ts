import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { HOST_CALLER, SERVICE_CALLER_HEADER, SERVICE_PASS_HEADER, conversationsFindResult, serviceDescriptor, type ConversationPlace } from 'kehikot-module-protocol'
import { vouchHost } from 'kehikot-module-protocol/serve'

import { ROUTES, adoptDoor, bringConversation, findConversations, mentions, startTask, type AdoptNeeds } from '../adopt.ts'
import { ADOPT, answer, listing, type Listing } from '../doors.ts'
import { Runs, headless, type Pty, type Viewer } from '../live.ts'
import { MANIFEST } from '../manifest.ts'
import { placeKey } from '../place.ts'
import { PROGRAM, type Program, type Recorded } from '../program.ts'
import { assign, attach, homeOf, ignore, isDetached, ownOf, readPlaces, sighted } from '../record.ts'
import { decide } from '../src/view/places.ts'
import { taskSession } from '../src/view/task.tsx'
import { writeConversation } from './transcripts.ts'

/**
 * Adopting a tracker item (protocol 2.88.0, adopt.ts): which conversations of a project worked on a ref
 * (`find`), filing one under a place only if it is where the host thinks (`bring`), a new conversation
 * fed a brief (`start`), and every route refused unless the host vouches for the request. Fixtures only:
 * records in scratch projects, conversation folders in the scratch home (test/setup.ts).
 */

const made: string[] = []
const project = () => {
  const one = realpathSync(mkdtempSync(join(tmpdir(), 'kehikko-antigravity-adopt-')))
  made.push(one)
  return one
}
afterAll(() => {
  for (const one of made) rmSync(one, { recursive: true, force: true })
})

const A = 'a1111111-1111-4111-8111-111111111111'
const B = 'b2222222-2222-4222-8222-222222222222'
const C = 'c3333333-3333-4333-8333-333333333333'
const D = 'd4444444-4444-4444-8444-444444444444'
const REAL = 'e5555555-5555-4555-8555-555555555555'
const WRITING = { epic: 'thesis', parts: ['methods'], kehikko: 'k1a2b3c4' }
const REVIEW = { epic: 'thesis', parts: [], kehikko: 'r9z8y7x6' }
const named = (place: { epic: string | null; parts: string[]; kehikko: string | null }) => ({ epic: place.epic, parts: place.parts, kehikko: place.kehikko ? { key: place.kehikko } : null })

const read = (dir: string) => {
  const got = readPlaces(dir)
  if (!got.ok) throw new Error(got.error)
  return got.value
}

/** What adopt.ts needs, with nothing running and nothing started unless a test says. */
function needs(more: Partial<AdoptNeeds> = {}): AdoptNeeds & { toldOf: unknown[] } {
  const toldOf: unknown[] = []
  return {
    program: PROGRAM,
    running: async () => new Set(),
    holding: () => false,
    runsIn: () => false,
    told: (project, assigned) => void toldOf.push({ project, assigned }),
    task: async () => ({ ok: false, why: 'nothing is started here' }),
    stop: () => ({ outcome: 'gone', why: '' }),
    toldOf,
    ...more,
  }
}

describe('the manifest', () => {
  test('provides conversations.finder and agent.tasks, in shapes the protocol takes', () => {
    expect(serviceDescriptor('conversations.finder', MANIFEST.services?.['conversations.finder'])).toEqual({ name: 'Antigravity', program: 'Antigravity CLI', find: ROUTES.find, bring: ROUTES.bring })
    expect(serviceDescriptor('agent.tasks', MANIFEST.services?.['agent.tasks'])).toEqual({ name: 'Antigravity', program: 'Antigravity CLI', start: ROUTES.start, view: '/app?session={session}', stop: ROUTES.stop, takes: ['folder', 'prepare'], reads: expect.stringContaining('plan mode') })
  })

  test('the view’s address names the conversation the page shows alone', () => {
    expect(taskSession(`?session=${A}`)).toBe(A)
    expect(taskSession('?session=nope')).toBeNull()
    expect(taskSession('')).toBeNull()
  })
})

describe('find', () => {
  test('lists the project’s recorded conversations: a title naming the ref is mentioned, the rest worked in its folder', async () => {
    const dir = project()
    assign(dir, named(WRITING), A, { label: 'Fix the login bug for !4721', lastActive: 1000 })
    sighted(dir, B, 'hook', 2000, 'Refactor the parser')
    sighted(dir, C, 'hook', 3000, 'Something about !47210')
    sighted(dir, D, 'hook', 4000, 'Not a Kehikot one, !4721')
    ignore(dir, D)
    for (const id of [A, B, C, D]) writeConversation(id, [], 5000)
    const found = await findConversations({ project: dir, refs: ['!4721'] }, needs({ running: async () => new Set([B]) }))
    expect(conversationsFindResult.safeParse({ conversations: found }).success).toBe(true)
    expect(found.map((one) => [one.session, one.match, one.reason])).toEqual([
      [A, 'mentioned', 'mentioned !4721'],
      [B, 'folder', 'worked in this repository'],
      [C, 'folder', 'worked in this repository'],
    ])
    expect(found[0]).toMatchObject({ title: 'Fix the login bug for !4721', folder: dir, place: WRITING, running: false })
    expect(found[1]).toMatchObject({ place: null, running: true })
  })

  test('never says created, pushed or branch: the record keeps no command and no branch, and the transcript is never read', async () => {
    const dir = project()
    sighted(dir, A, 'hook', 1000, 'feat/login')
    writeConversation(A, ['{"gh pr create":"!9"}'], 1000)
    const found = await findConversations({ project: dir, refs: ['!9'], branch: 'feat/login' }, needs())
    expect(found.map((one) => one.match)).toEqual(['folder'])
  })

  test('a conversation this computer has no folder for, and a project that is not a folder, give nothing', async () => {
    const dir = project()
    sighted(dir, 'f6666666-6666-4666-8666-666666666666', 'hook', 1000, 'gone')
    expect(await findConversations({ project: dir, refs: ['#1'] }, needs())).toEqual([])
    expect(await findConversations({ project: join(dir, 'nowhere'), refs: ['#1'] }, needs())).toEqual([])
  })

  test('a ref is matched as a whole spelling, never inside a longer one', () => {
    expect(mentions('Review !4721 now', '!4721')).toBe(true)
    expect(mentions('owner/repo#12: tidy', 'owner/repo#12')).toBe(true)
    expect(mentions('#123', '#12')).toBe(false)
    expect(mentions('PROJ-12 and more', 'proj-12')).toBe(true)
    expect(mentions('XPROJ-12', 'PROJ-12')).toBe(false)
  })
})

describe('bring', () => {
  test('files a conversation that belongs nowhere under the place, as /kehikot-here would', () => {
    const dir = project()
    sighted(dir, A, 'hook', 1000, 'loose')
    writeConversation(A)
    const n = needs()
    const said = bringConversation({ project: dir, session: A, to: WRITING, from: null }, n)
    expect(said).toEqual({ outcome: 'brought', place: { ...WRITING, space: ['thesis', 'methods'] }, resumed: false, why: '' })
    const after = read(dir)
    expect(homeOf(after, A)).toBe(placeKey(named(WRITING)))
    /* The place had none: it is the place's own now, and it has its token. */
    expect(after.places[placeKey(named(WRITING))]!.own).toBe(A)
    expect(after.sessions[A]!.token).toBeTruthy()
    expect(n.toldOf).toEqual([{ project: dir, assigned: { key: placeKey(named(WRITING)), session: A } }])
  })

  test('refuses one filed under another place, says where, and never moves it', () => {
    const dir = project()
    assign(dir, named(REVIEW), A, { label: 'review work' })
    writeConversation(A)
    const before = JSON.stringify(read(dir))
    const said = bringConversation({ project: dir, session: A, to: WRITING, from: null }, needs())
    expect(said.outcome).toBe('elsewhere')
    expect(said.place).toEqual({ ...REVIEW, space: ['thesis'] })
    expect(JSON.stringify(read(dir))).toBe(before)
  })

  test('re-filed from one place to another, the old place lets it go (#817)', () => {
    const dir = project()
    assign(dir, named(REVIEW), A, { label: 'review work' })
    writeConversation(A)
    expect(bringConversation({ project: dir, session: A, to: WRITING, from: REVIEW }, needs()).outcome).toBe('brought')
    const after = read(dir)
    expect(after.places[placeKey(named(REVIEW))]?.sessions).toEqual([])
    expect(after.places[placeKey(named(REVIEW))]?.own).toBeUndefined()
    expect(homeOf(after, A)).toBe(placeKey(named(WRITING)))
  })

  test('undo: to no place from the place it was brought to takes it back; from a place it has left, nothing changes', () => {
    const dir = project()
    sighted(dir, A, 'hook', 1000, 'loose')
    writeConversation(A)
    expect(bringConversation({ project: dir, session: A, to: WRITING, from: null }, needs()).outcome).toBe('brought')
    const back = bringConversation({ project: dir, session: A, to: null, from: WRITING }, needs())
    expect(back).toEqual({ outcome: 'brought', place: null, resumed: false, why: '' })
    const after = read(dir)
    expect(homeOf(after, A)).toBeNull()
    expect(Object.values(after.places).some((entry) => entry.sessions.includes(A))).toBe(false)
    expect(isDetached(after, A)).toBe(true)
    /* Somebody moved it since: an undo from WRITING no longer applies. */
    assign(dir, named(REVIEW), A)
    expect(bringConversation({ project: dir, session: A, to: null, from: WRITING }, needs())).toMatchObject({ outcome: 'elsewhere', place: REVIEW })
    expect(homeOf(read(dir), A)).toBe(placeKey(named(REVIEW)))
  })

  test('a running conversation this module holds gains the place at once, and is not restarted', () => {
    const dir = project()
    sighted(dir, A, 'hook', 1000, 'running')
    writeConversation(A)
    const held: unknown[] = []
    const said = bringConversation({ project: dir, session: A, to: WRITING, from: null }, needs({ holding: (p, s, place) => (held.push([p, s, place]), true) }))
    expect(said).toMatchObject({ outcome: 'brought', resumed: true })
    expect(held).toEqual([[dir, A, { ...named(WRITING), space: [{ id: 'thesis' }, { id: 'methods' }] }]])
  })

  test('the whole space path, the same at every depth: Root, depth 1 and depth 4 are found, brought and said back where they are', async () => {
    const depths: { place: ConversationPlace; space: string[] }[] = [
      { place: { epic: null, parts: [], kehikko: 'k1a2b3c4' }, space: [] },
      { place: { epic: 'thesis', parts: [], kehikko: 'k1a2b3c4', space: ['thesis'] }, space: ['thesis'] },
      { place: { epic: 'thesis', parts: ['methods'], kehikko: 'k1a2b3c4', space: ['thesis', 'methods', 'errors', 'retries'] }, space: ['thesis', 'methods', 'errors', 'retries'] },
    ]
    for (const { place, space } of depths) {
      /* Root's path is left unsaid until hosts read protocol 2.146.1: its epic, null, says it. */
      const said = { ...place, ...(space.length ? { space } : {}) }
      const dir = project()
      sighted(dir, A, 'hook', 1000, 'loose')
      writeConversation(A)
      /* Brought there: filed under that space's own key, and said back as that place. */
      expect(bringConversation({ project: dir, session: A, to: place, from: null }, needs())).toEqual({ outcome: 'brought', place: said, resumed: false, why: '' })
      expect(homeOf(read(dir), A)).toBe(placeKey({ epic: place.epic, parts: place.parts, kehikko: null, space: space.map((id) => ({ id })) }))
      /* Found there. */
      const found = await findConversations({ project: dir, refs: ['!1'] }, needs())
      expect(found.map((one) => one.place)).toEqual([said])
      expect(conversationsFindResult.safeParse({ conversations: found }).success).toBe(true)
      /* Brought from there, by the same place: the compare-and-set matches at every depth. */
      expect(bringConversation({ project: dir, session: A, to: null, from: place }, needs()).outcome).toBe('brought')
      expect(homeOf(read(dir), A)).toBeNull()
    }
  })

  test('the handle `start` answered stands for the conversation it started', async () => {
    const dir = project()
    const w = world()
    await w.runs.task(dir, named(REVIEW), 'do it', 'Do it', undefined, '77777777-7777-4777-8777-777777777777')
    expect(w.runs.sessionOf('77777777-7777-4777-8777-777777777777')).toBe(REAL)
    const said = bringConversation({ project: dir, session: '77777777-7777-4777-8777-777777777777', to: WRITING, from: REVIEW }, needs({ sessionOf: (asked) => w.runs.sessionOf(asked), runsIn: () => true }))
    expect(said).toMatchObject({ outcome: 'brought', place: WRITING })
    expect(homeOf(read(dir), REAL)).toBe(placeKey(named(WRITING)))
    w.runs.endAll()
  })

  test('a reason is clipped to what the host reads', () => {
    const said = bringConversation({ project: `/${'x'.repeat(900)}`, session: A, to: WRITING, from: null }, needs())
    expect(said.outcome).toBe('declined')
    expect(said.why.length).toBeLessThanOrEqual(400)
  })

  test('a conversation the project never had is no such session', () => {
    const dir = project()
    writeConversation(B)
    expect(bringConversation({ project: dir, session: B, to: WRITING, from: null }, needs()).outcome).toBe('no-such-session')
    expect(bringConversation({ project: dir, session: 'not-an-id', to: WRITING, from: null }, needs()).outcome).toBe('no-such-session')
    expect(read(dir).sessions).toEqual({})
  })
})

class FakePty implements Pty {
  pid = 0
  killed = false
  private exited: (exit: { exitCode: number }) => void = () => {}
  constructor(readonly args: string[], readonly cwd: string) {}
  onData() {}
  onExit(heard: (exit: { exitCode: number }) => void) {
    this.exited = heard
  }
  write() {}
  resize() {}
  kill() {
    if (this.killed) return
    this.killed = true
    this.exited({ exitCode: 129 })
  }
}

/** Runs with a stand-in CLI: it says its conversation's id (`REAL`) once it has been started, unless `silent`; or at once, when it `has` it already. */
function world(silent = false, has = false) {
  const ptys: FakePty[] = []
  const kept: Recorded[] = []
  const program: Program = {
    ...PROGRAM,
    find: () => ({ file: '/fake/bin/agy', looked: ['/fake/bin'], usual: [] }),
    supports: async () => ({ ok: true, missing: null, tells: false, lists: true, names: false, configures: false, plugins: false, settings: false }),
    active: async () => ({ known: true, active: [] }),
    settled: async () => (has || (ptys.length && !silent) ? REAL : null),
    topOf: async () => (has || (ptys.length && !silent) ? { id: REAL } : null),
    /* The conversations a test says the program keeps; none unless it does. */
    sessions: async () => [...kept],
  }
  const runs = new Runs({ program, screen: headless, every: null, watchEvery: null, spawn: (_file, args, options) => {
    const pty = new FakePty(args, options.cwd)
    ptys.push(pty)
    return pty
  } })
  return { runs, ptys, program, kept }
}

describe('start', () => {
  test('starts a NEW conversation in the project with the brief as its first prompt, files it under the place, and answers its id', async () => {
    const dir = project()
    const w = world()
    let reported: (params: unknown) => void = () => {}
    const report = new Promise((done) => (reported = done))
    const fetch = (async (_url: string, init?: RequestInit) => {
      reported(JSON.parse(String(init?.body)).params)
      return Response.json({ ok: true, data: { outcome: 'told', why: '' } })
    }) as unknown as typeof globalThis.fetch
    const said = await startTask(
      { project: dir, brief: 'Review !4721 and say what is left.', place: WRITING, title: 'Review !4721' },
      needs({
        program: { ...PROGRAM, find: () => ({ file: '/fake/bin/agy', looked: [], usual: [] }), newId: () => 'h-handle' },
        task: (p, place, brief, title) => w.runs.task(p, place, brief, title),
        report: { env: { KEHIKOT_HOST: 'http://127.0.0.1:4170' }, fetch, log: () => {} },
      }),
    )
    /* Accepted at once (protocol 2.99.0); the conversation and its id come after, reported to the host. */
    expect(said).toEqual({ outcome: 'started', session: 'h-handle', why: '', pending: true })
    expect(await report).toEqual({ session: 'h-handle', conversation: REAL, outcome: 'started', why: '' })
    expect(w.ptys.length).toBe(1)
    expect(w.ptys[0]!.args).toEqual(['-i', 'Review !4721 and say what is left.'])
    expect(w.ptys[0]!.cwd).toBe(dir)
    const after = read(dir)
    expect(homeOf(after, REAL)).toBe(placeKey(named(WRITING)))
    expect(after.sessions[REAL]!.label).toBe('Review !4721')
    /* The view finds it: where the page that shows it alone opens it. */
    expect(w.runs.taskTarget(REAL)).toMatchObject({ projectPath: dir, place: { epic: 'thesis', parts: ['methods'], kehikko: { key: 'k1a2b3c4' } } })
    w.runs.endAll()
  })

  test('no place is the project’s own; a brief that starts with a dash is never read as a flag', async () => {
    const dir = project()
    const w = world()
    const said = await w.runs.task(dir, { epic: null, parts: [], kehikko: null }, '--yolo please')
    expect(said).toEqual({ ok: true, session: REAL })
    expect(w.ptys[0]!.args).toEqual(['-i', ' --yolo please'])
    expect(homeOf(read(dir), REAL)).toBe(':kehikot.antigravity')
    w.runs.endAll()
  })

  /* Jalez/kehikko#827: a task the host starts with NO place is listed at the root, and is never the root's own nor its home. */
  const ROOT = { epic: null, parts: [] as string[], kehikko: null }
  const ROOT_KEY = placeKey(ROOT)
  const viewer: Viewer = { output() {}, say() {}, close() {} }
  /** The host's `start` with no place, through the door's own wiring (doors.ts `ADOPT`): every argument passed on. */
  async function placelessTask(dir: string, w: ReturnType<typeof world>) {
    let reported: (params: unknown) => void = () => {}
    const report = new Promise((done) => (reported = done))
    const fetch = (async (_url: string, init?: RequestInit) => {
      reported(JSON.parse(String(init?.body)).params)
      return Response.json({ ok: true, data: { outcome: 'told', why: '' } })
    }) as unknown as typeof globalThis.fetch
    const said = await startTask(
      { project: dir, brief: 'Look into the list', place: null, title: 'Look' },
      needs({
        program: { ...PROGRAM, find: () => ({ file: '/fake/bin/agy', looked: [], usual: [] }), newId: () => 'h-handle' },
        task: (p, place, brief, title, id, step, prepare, folder, placeless) => w.runs.task(p, place, brief, title, undefined, id, step, prepare, folder, placeless),
        report: { env: { KEHIKOT_HOST: 'http://127.0.0.1:4170' }, fetch, log: () => {} },
      }),
    )
    expect(said).toMatchObject({ outcome: 'started' })
    expect(await report).toMatchObject({ conversation: REAL, outcome: 'started' })
  }

  test('a task started with no place is listed at the root, with no home, and opening it there does not make it the root’s own', async () => {
    const dir = project()
    const w = world()
    await placelessTask(dir, w)
    let after = read(dir)
    expect(after.places[ROOT_KEY]?.sessions).toContain(REAL)
    expect(after.places[ROOT_KEY]?.own).toBeUndefined()
    expect(ownOf(after, ROOT_KEY)).toBeNull()
    expect(after.sessions[REAL]?.home).toBeUndefined()
    expect(homeOf(after, REAL)).toBeNull()
    expect(after.sessions[REAL]?.task).toBe(true)
    const said = (await listing(dir, ROOT_KEY, w.runs)) as Listing
    expect(said.sessions.map((one) => one.id)).toContain(REAL)
    expect(said.own).toBeNull()
    /* The page opens it at the root: listed there, still not its own, still no home. */
    expect('code' in (await w.runs.open({ what: 'session', projectPath: dir, place: ROOT, session: REAL, cols: 100, rows: 30 }, viewer))).toBe(false)
    after = read(dir)
    expect(after.places[ROOT_KEY]?.own).toBeUndefined()
    expect(ownOf(after, ROOT_KEY)).toBeNull()
    expect(after.sessions[REAL]?.home).toBeUndefined()
    expect(homeOf(after, REAL)).toBeNull()
    w.runs.endAll()
  })

  test('after a restart a task started with no place is still found by its id, listed at the root, and not its own', async () => {
    const dir = project()
    const w = world()
    await placelessTask(dir, w)
    w.runs.endAll()
    /* A restart: a fresh `Runs` over the same project record, which it knows of by its folder. */
    const again = world(false, true)
    expect(again.runs.taskTarget(REAL, dir)).toMatchObject({ projectPath: dir, place: { epic: null, parts: [] } })
    const said = (await listing(dir, ROOT_KEY, again.runs)) as Listing
    expect(said.sessions.map((one) => one.id)).toContain(REAL)
    expect(said.own).toBeNull()
    /* Found by its id from the projects it knows too, with no project named (the scan once read only a home). */
    expect(again.runs.taskTarget(REAL)).toMatchObject({ projectPath: dir, place: { epic: null, parts: [] } })
    expect('code' in (await again.runs.open({ what: 'session', projectPath: dir, place: ROOT, session: REAL, cols: 100, rows: 30 }, viewer))).toBe(false)
    const after = read(dir)
    expect(after.places[ROOT_KEY]?.sessions).toContain(REAL)
    expect(after.places[ROOT_KEY]?.own).toBeUndefined()
    expect(ownOf(after, ROOT_KEY)).toBeNull()
    expect(after.sessions[REAL]?.home).toBeUndefined()
    expect(homeOf(after, REAL)).toBeNull()
    again.runs.endAll()
  })

  test('a CLI that has not said its conversation within the wait is reported failed, in words, and runs on under its run’s id', async () => {
    const dir = project()
    const w = world(true)
    const said = await w.runs.task(dir, named(WRITING), 'do it', '', 300, '77777777-7777-4777-8777-777777777777')
    expect(said).toMatchObject({ ok: false, why: expect.stringMatching(/before starting it again/) })
    expect(w.runs.find('77777777-7777-4777-8777-777777777777')?.ended).toBe(false)
    expect(w.ptys[0]!.killed).toBeFalsy()
    w.runs.endAll()
  })

  test('declined at once when Antigravity is not installed', async () => {
    const said = await startTask({ project: project(), brief: 'x', place: null, title: 't' }, needs({ program: { ...PROGRAM, find: () => ({ file: null, looked: [], usual: [] }) } }))
    expect(said).toMatchObject({ outcome: 'declined', session: null, pending: false })
  })
})

describe('only the host is answered', () => {
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    new Request(`http://127.0.0.1:8120${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
  const info = (request: Request) => ({ asker: 'program' as const, url: new URL(request.url), ticket: null, secret: true, session: true })

  test('every route refuses a request the host does not vouch for, with 403, and reads nothing', async () => {
    let asked = 0
    const door = adoptDoor(() => {
      asked += 1
      return needs()
    })
    for (const path of [ROUTES.find, ROUTES.bring, ROUTES.start]) {
      const request = post(path, { project: '/x', refs: ['#1'] })
      const answer = await door(request, info(request))
      expect(answer?.status).toBe(403)
    }
    /* The server's own door too: no host answers in the tests (test/setup.ts), so nothing is vouched for. */
    for (const path of [ROUTES.find, ROUTES.bring, ROUTES.start]) {
      const request = post(path, {}, { [SERVICE_CALLER_HEADER]: HOST_CALLER, [SERVICE_PASS_HEADER]: 'x'.repeat(43) })
      expect((await ADOPT(request, info(request)))?.status).toBe(403)
    }
    expect(asked).toBe(0)
  })

  test('a body too large is refused', async () => {
    const door = adoptDoor(() => needs(), (async () => ({ ok: true })) as unknown as typeof vouchHost)
    const request = post(ROUTES.start, { project: '/x', brief: 'b'.repeat(300 * 1024), place: null, title: 't' })
    expect((await door(request, info(request)))?.status).toBe(413)
  })

  test('a pass the host minted is answered; anything else is left to the doors', async () => {
    const dir = project()
    sighted(dir, A, 'hook', 1000, 'about #12')
    writeConversation(A)
    const minted = new Set(['p'.repeat(43)])
    const vouch: typeof vouchHost = (headers) =>
      vouchHost(headers, { env: { KEHIKOT_ORIGINS: 'http://127.0.0.1:4170' }, fetch: (async (url: string) => Response.json({ ok: true, minted: minted.delete(new URL(url).searchParams.get('pass') ?? '') })) as unknown as typeof fetch })
    const door = adoptDoor(() => needs(), vouch)
    const request = post(ROUTES.find, { project: dir, refs: ['#12'] }, { [SERVICE_CALLER_HEADER]: HOST_CALLER, [SERVICE_PASS_HEADER]: 'p'.repeat(43) })
    const answer = await door(request, info(request))
    expect(answer?.status).toBe(200)
    expect(((await answer!.json()) as { conversations: { session: string; match: string }[] }).conversations).toEqual([expect.objectContaining({ session: A, match: 'mentioned' })])
    /* Spent: the same pass again is refused. */
    const again = post(ROUTES.find, { project: dir, refs: ['#12'] }, { [SERVICE_CALLER_HEADER]: HOST_CALLER, [SERVICE_PASS_HEADER]: 'p'.repeat(43) })
    expect((await door(again, info(again)))?.status).toBe(403)
    const other = new Request('http://127.0.0.1:8120/api/state', { method: 'POST' })
    expect(await door(other, info(other))).toBeUndefined()
  })
})

/* Jalez/kehikko-codex#121: a running conversation moved with `set_my_place` (the host's `bring`) was still listed,
   and opened by itself, in the space it left, because a live run was listed at the place it was launched at. It is
   on the place it was filed under, in the per-place list the page's chooser opens from and in the `sessions` door,
   while its process keeps running. */
describe('a running conversation moved to another space', () => {
  const HELD = Symbol.for('kehikot.antigravity.runs')
  const shared = globalThis as Record<symbol, unknown>
  type World = ReturnType<typeof world>

  /** What the `sessions` door lists at one place, asked with this world's runs. */
  async function door(w: World, dir: string, place: typeof WRITING): Promise<string[]> {
    const was = shared[HELD]
    shared[HELD] = w.runs
    try {
      const reply = await answer('POST', '/mcp', new URLSearchParams(), { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'sessions', arguments: { projectPath: dir, place } } }, null)
      const text = (reply?.body as { result?: { content?: { text: string }[] } }).result?.content?.[0]?.text ?? ''
      const json = text.slice(text.indexOf('['))
      return json.startsWith('[') ? (JSON.parse(json) as { id: string }[]).map((one) => one.id) : []
    } finally {
      shared[HELD] = was
    }
  }

  /** The place as its page reads it: who is listed, which run it calls its own, and what opens by itself. */
  async function at(w: World, dir: string, place: typeof WRITING) {
    const said = (await listing(dir, placeKey(named(place)), w.runs, w.program)) as Listing
    const opens = decide(said)
    return {
      listed: said.sessions.map((one) => one.id),
      here: said.running.filter((one) => one.here).map((one) => one.id),
      opens: opens.do === 'open' ? opens.session : opens.do,
    }
  }

  async function started() {
    const dir = project()
    const w = world()
    expect(await w.runs.task(dir, named(REVIEW), 'do it', 'Do it')).toEqual({ ok: true, session: REAL })
    const run = w.runs.find(REAL)!
    expect((await at(w, dir, REVIEW)).opens).toBe(REAL)
    return { dir, w, run }
  }

  const move = (w: World, dir: string, from: typeof WRITING, to: typeof WRITING) =>
    bringConversation({ project: dir, session: REAL, to, from }, needs({ runsIn: (_project, id) => Boolean(w.runs.find(id)), holding: (_project, session, place) => w.runs.holding(session, place) }))

  test('the space it left, now empty, no longer lists or opens it; the one it went to does, and nothing restarted', async () => {
    const { dir, w, run } = await started()
    expect(move(w, dir, REVIEW, WRITING)).toMatchObject({ outcome: 'brought', resumed: true })

    expect(await at(w, dir, REVIEW)).toEqual({ listed: [], here: [], opens: null })
    expect(await at(w, dir, WRITING)).toEqual({ listed: [REAL], here: [REAL], opens: REAL })
    expect(await door(w, dir, REVIEW)).toEqual([])
    expect(await door(w, dir, WRITING)).toEqual([REAL])

    /* The same run, still going, with the one terminal it had. */
    expect(w.runs.find(REAL)).toBe(run)
    expect(run.ended).toBe(false)
    expect(w.ptys).toHaveLength(1)
    w.runs.endAll()
  })

  test('there and back, and there again: it is listed only where it is each time', async () => {
    const { dir, w, run } = await started()
    move(w, dir, REVIEW, WRITING)
    expect(move(w, dir, WRITING, REVIEW)).toMatchObject({ outcome: 'brought', resumed: true })
    expect(await at(w, dir, REVIEW)).toEqual({ listed: [REAL], here: [REAL], opens: REAL })
    expect(await at(w, dir, WRITING)).toEqual({ listed: [], here: [], opens: null })
    expect(await door(w, dir, REVIEW)).toEqual([REAL])
    expect(await door(w, dir, WRITING)).toEqual([])

    move(w, dir, REVIEW, WRITING)
    expect(await at(w, dir, REVIEW)).toEqual({ listed: [], here: [], opens: null })
    expect(await at(w, dir, WRITING)).toEqual({ listed: [REAL], here: [REAL], opens: REAL })
    expect(await door(w, dir, REVIEW)).toEqual([])
    expect(await door(w, dir, WRITING)).toEqual([REAL])
    expect(w.runs.find(REAL)).toBe(run)
    expect(run.ended).toBe(false)
    expect(w.ptys).toHaveLength(1)
    w.runs.endAll()
  })

  test('another conversation of the space it left stays there, and is what opens there now', async () => {
    const { dir, w } = await started()
    writeConversation(C, [], '2026-11-01T10:00:00Z')
    w.kept.push({ id: C, label: 'the other conversation of the review', lastActive: Date.parse('2026-11-01T10:00:00Z') } as Recorded)
    attach(dir, named(REVIEW), C)

    move(w, dir, REVIEW, WRITING)
    expect(await at(w, dir, REVIEW)).toEqual({ listed: [C], here: [], opens: C })
    expect(await at(w, dir, WRITING)).toEqual({ listed: [REAL], here: [REAL], opens: REAL })
    expect(await door(w, dir, REVIEW)).toEqual([C])
    expect(await door(w, dir, WRITING)).toEqual([REAL])
    w.runs.endAll()
  })
})
