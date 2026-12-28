import { fixtureModule } from './repositories.ts'
import { TerminalWorld } from 'kehikot-agent-kit/behaviour/place-world'
import { expect } from 'bun:test'
import { agentMessageSchema } from 'kehikot-module-protocol'
import { ID } from '../ids.ts'
import { tidy } from '../recordModel.ts'
import { change } from '../recordStorage.ts'
import { randomUUID } from 'node:crypto'
import { chmodSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'

import type { PlacesWorld } from 'kehikot-agent-kit/behaviour/places-steps'

import { answer, type Listing } from '../doors.ts'
import { placeEntryFor, Runs, TICKET, headless } from '../live.ts'
import { placeKey } from '../place.ts'
import { brainDir, learnTitle, recordFile, transcriptOf, type Program } from '../program.ts'
import { type Places, assign, homeOf, born, follow, byToken, passToken, flushRecord, markSession, readPlaces } from '../record.ts'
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

export class AntigravityWorld extends TerminalWorld<Listing, Places, Program, ReturnType<Runs['showingIn']>> implements PlacesWorld {
  constructor() {
    super({ label: 'Antigravity', ticket: TICKET, answer, decide, placeKey, born, markSession }, {
      readPlaces, change, homeOf, placeEntryFor, assign, follow, passToken, byToken, tidy,
    }, {
      ...fixtureModule.terminal, flushRecord,
      stored: async (project, id) => (await recordFile(project, id)) !== null,
      install: [join(import.meta.dir, '..', 'test', 'stand-in'), process.env, delimiter, {
        runtime: Bun.fileURLToPath(import.meta.resolve('kehikot-agent-kit/behaviour/stand-in')), names: ['agy', 'agy.ts'], executable: ['agy', 'agy.ts'], copyFileSync, chmodSync,
      }],
    })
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

  async handoff(from: string, to: string, space: string): Promise<void> {
    const { old, next, token } = this.continuation(from, to)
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
    this.checkOwner(disk, space, old, next, token)
  }

  async switchOnly(from: string, to: string): Promise<void> {
    const { old, next, token } = this.terminalSwitch(from, to)
    this.must(change(this.project, (places) => { places.sessions[old]!.token = token }, true))
    const program = this.switching()
    const runs = new Runs({
      program, screen: headless, every: null, watchEvery: null, meterEvery: null,
      host: null, doors: async () => [], place: async () => null, configBase: this.dir('config'),
      spawn: () => ({ pid: 0, write() {}, resize() {}, kill() {}, onData() {}, onExit() {} }),
    })
    const { run, owns, switchTo } = await this.switchViewer<import('../live.ts').Run>(old, to, token, this.running, runs)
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
      await this.checkSwitched(owns, runs, token, old)
    }
    await this.restoreDelivery(old, extra, owns, switchTo)
  }
}
