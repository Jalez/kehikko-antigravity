import { securityProgram, PrivateDoorsWorld, sessionDoor } from 'kehikot-agent-kit/behaviour/security-steps'
import { fixtureModule } from './repositories.ts'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { doorUrl, doorsFetch, mintLaunchSecret } from 'kehikot-module-protocol/serve'
import { AgentBench } from 'kehikot-module-protocol/testing'

import { ROUTES } from '../adopt.ts'
import { guard } from '../context.ts'
import { type SessionDoor } from '../doorConfig.ts'
import { ADOPT, BUILD, MANIFEST, MOST_READ, TICKET, answer, ours, stream } from '../doors.ts'
import { here } from '../here.ts'
import { Runs, headless } from '../live.ts'
import { ID } from '../manifest.ts'
import { PROGRAM, brainDir, learnTitle, transcriptOf, type Active, type Program } from '../program.ts'
import { assign, flushRecord, homeOf, readPlaces, sighted } from '../record.ts'
import { sessionKit } from '../skills.ts'

/**
 * The world of the security scenarios (`@world:security`): the real module's doors as its server mounts them
 * (`serve.ts` and `vite.config.ts`: the host's routes, `ADOPT`, before the protocol's doors over `answer`), its
 * `/kehikot-here`, its tool hook (`guard`, what `guard.sh` asks at `/api/guard`) and the folder it writes for a
 * session (`sessionKit`: `.agents/mcp_config.json`); a stand-in Kehikot of the protocol's (`AgentBench`: a host on
 * 127.0.0.1 that issues keys, mints passes and answers messages only for what the module's record still places);
 * and a temporary project that is a git repository with a worktree beside it.
 *
 * Antigravity is never run: what the CLI would say is running is a list this world keeps, and a conversation's
 * record is written where the CLI keeps one (`brain/<id>/…`, in the scratch home of `test/setup.ts`).
 *
 * Conversations are named by title in the sentences; this keeps which id and key each one is.
 */

const KEHIKKO = { key: 'k1a2b3c4' }
const MODULE_ORIGIN = 'http://127.0.0.1:8120'

export class SecurityWorld extends PrivateDoorsWorld {
  protected readonly running: Active[] = []
  private readonly program: Program
  protected readonly runs: Runs
  constructor() {
    super({
      folders: fixtureModule.folders('security'),
      before: (request, url) => ADOPT(request, { url } as never),
      here: (id, holds) => here(id, '', this.placement(holds, this.program, this.runs), this.project),
      doorsFetch, routes: { stream, build: BUILD, page: { title: 'Antigravity', ticket: TICKET }, maxBodyBytes: MOST_READ, ours },
      ...fixtureModule.security, guardModule: 'kehikot.worktrees', otherModule: 'kehikot.queue',
      bench: AgentBench, manifest: MANIFEST, answer,
      module: ID, origin: MODULE_ORIGIN, kehikko: KEHIKKO, env: process.env, secretName: 'KEHIKOT_LAUNCH_SECRET',
      mintLaunchSecret, join, assign,
    }, { readFileSync, statSync })
    const running = this.running
    /* Antigravity that can be asked what runs (an agy process started on a conversation by id): what it lists is what `/kehikot-here` believes first. */
    this.program = securityProgram(PROGRAM, '/fake/bin/agy', running)
    this.runs = new Runs({ program: this.program, spawn: () => { throw new Error('nothing is started here') }, screen: headless, every: null, watchEvery: null })
  }

  /** A new conversation's id, nothing written: one no other scenario of the run has given a record (they share a scratch home). */
  private newId(title: string): string {
    this.n += 1
    const id = randomUUID()
    this.ids.set(title, id)
    return id
  }

  /** A conversation this computer has, with its record where Antigravity keeps one (`brain/<id>/…`). */
  protected conversation(title: string): string {
    const id = this.newId(title)
    learnTitle(id, title)
    const file = transcriptOf(id)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, `${JSON.stringify({ type: 'user', conversationId: id, cwd: this.project, timestamp: new Date().toISOString(), content: title })}\n`)
    this.undo.push(() => rmSync(brainDir(id), { recursive: true, force: true }))
    return id
  }

  // ------------------------------------------------------------------ the launch key


  /** The doors Kehikot hands a conversation, as the module writes them into the session's own folder for Antigravity to start with. */
  async writesDoors(): Promise<void> {
    const doors: SessionDoor[] = [sessionDoor('kehikot.notes', 'notes', doorUrl)]
    /* Nothing answers for the door's module: its skills are not this scenario's. */
    const kit = await sessionKit(doors, { base: this.dir('config'), personal: [], fetch: (async () => new Response('', { status: 404 })) as unknown as typeof fetch })
    this.doorsFile = join(kit.dir, '.agents', 'mcp_config.json')
  }

  // ------------------------------------------------------------------ Kehikot's services: find and bring

  /** One the project's record has seen (its hooks reported it), filed under no place: what `bring` takes as the project's. */
  unplaced(title: string): void {
    const id = this.conversation(title)
    const written = sighted(this.project, id, 'hook', Date.now(), title)
    if (!written.ok) throw new Error(written.error)
  }

  /** `bring` through the module's server: `as` is who calls, and with what pass. */
  async brings(title: string, space: string, as: 'nobody' | 'another module' | 'an unminted pass' | 'Kehikot'): Promise<void> {
    const headers = await this.headers(as)
    const to = { epic: space.toLowerCase(), parts: [], kehikko: KEHIKKO.key }
    const response = await this.server(new Request(new URL(ROUTES.bring, MODULE_ORIGIN), { method: 'POST', headers, body: JSON.stringify({ project: this.project, session: this.id(title), to, from: null }) }))
    this.said = { status: response.status, text: await response.text() }
  }

  async finds(as: 'nobody' | 'Kehikot'): Promise<void> {
    const headers = await this.headers(as)
    const response = await this.server(new Request(new URL(ROUTES.find, MODULE_ORIGIN), { method: 'POST', headers, body: JSON.stringify({ project: this.project, refs: ['#9'] }) }))
    this.said = { status: response.status, text: await response.text() }
  }

  async filedUnder(title: string): Promise<string | null> {
    flushRecord()
    return this.filed(title, existsSync, readPlaces, homeOf)
  }

  // ------------------------------------------------------------------ /kehikot-here

  /** A conversation id nothing has seen: Antigravity does not list it, and this computer has no record of it. */
  stranger(title: string): void {
    this.newId(title)
  }



  // ------------------------------------------------------------------ edit guards

  /**
   * Antigravity's PreToolUse hook for one edit, as `guard.sh` hands it to the module (`POST /api/guard`): the tool
   * call (`toolCall: { name, args: { TargetFile } }`) and the session's workspace paths, a relative file read
   * against the first.
   */
  async edits(title: string, tool: string, file: string, where: string, relative = false): Promise<void> {
    const path = this.fileIn(where, file)
    const workspace = relative ? path.slice(0, -file.length - 1) : this.project
    const input = { conversationId: this.id(title), stepIdx: 1, toolCall: { name: tool, args: { TargetFile: relative ? file : path, CodeContent: 'x' } }, workspacePaths: [workspace] }
    const token = this.keys.get(title)!
    const said = await guard(
      { session: this.id(title), token, input },
      this.guardNeeds(token, this.program, async () => ({ doors: [], modules: [], absent: [], messages: null, guards: this.guards }) as never),
    )
    const denied = said !== null && typeof said === 'object' && 'decision' in said && said.decision === 'deny'
    this.said = { status: denied ? 403 : 200, text: said ? JSON.stringify(said) : '' }
  }

  async end(): Promise<void> {
    /* What the module holds is on disk before its project goes. */
    flushRecord()
    await this.closeScenario()
  }
}
