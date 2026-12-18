import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { HOST_CALLER, SERVICE_CALLER_HEADER, SERVICE_PASS_HEADER, placedGuardsSchema } from 'kehikot-module-protocol'
import { doorUrl, doorsFetch, mintLaunchSecret } from 'kehikot-module-protocol/serve'
import { AgentBench } from 'kehikot-module-protocol/testing'

import { ROUTES } from '../adopt.ts'
import { guard } from '../context.ts'
import { freshToken, type SessionDoor } from '../doorConfig.ts'
import { ADOPT, BUILD, MANIFEST, MOST_READ, TICKET, answer, ours, stream } from '../doors.ts'
import { here, type HereNeeds } from '../here.ts'
import { Runs, headless } from '../live.ts'
import { ID } from '../manifest.ts'
import { placeKey } from '../place.ts'
import { PROGRAM, brainDir, learnTitle, transcriptOf, type Active, type Program } from '../program.ts'
import { assign, flushRecord, homeOf, readPlaces, sighted, tokenFor, type NamedPlace } from '../record.ts'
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
const HOST_ORIGIN = 'http://127.0.0.1:4170'

/** The guard a module like Worktrees places on a kehikko (protocol 2.78.0): no edit in a main checkout. */
const WORKTREES_GUARD = (why: string) =>
  placedGuardsSchema.parse([{ module: 'kehikot.worktrees', name: 'Worktrees', guard: { id: 'main-checkout', tool: 'edit', match: { checkouts: ['main'] }, action: 'deny', why } }])

const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' }
function git(cwd: string, ...args: string[]): void {
  const done = Bun.spawnSync(['git', ...args], { cwd, env: GIT_ENV })
  if (done.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${done.stderr.toString()}`)
}

export interface Said {
  status: number
  text: string
}

export class SecurityWorld {
  readonly project: string
  private readonly made: string[] = []
  private readonly undo: (() => unknown)[] = []
  private readonly ids = new Map<string, string>()
  private readonly keys = new Map<string, string>()
  private readonly running: Active[] = []
  private readonly program: Program
  private readonly runs: Runs
  private bench: AgentBench | null = null
  private secret: string | null = null
  private n = 0
  /** What the last ask was answered. */
  said: Said | null = null
  /** The doors file the module wrote for a conversation. */
  doorsFile: string | null = null
  /** The guards Kehikot says are placed on the conversation's kehikko. */
  private guards: ReturnType<typeof WORKTREES_GUARD> = []
  /** The project's worktrees, by name. */
  private readonly worktrees = new Map<string, string>()

  constructor() {
    this.project = this.dir('project')
    const running = this.running
    /* Antigravity that can be asked what runs (an agy process started on a conversation by id): what it lists is what `/kehikot-here` believes first. */
    this.program = {
      ...PROGRAM,
      find: () => ({ file: '/fake/bin/agy', looked: ['/fake/bin'], usual: [] }),
      supports: async () => ({ ok: true, missing: null, tells: false, lists: true, names: false, configures: false, plugins: false }),
      active: async () => ({ known: true, active: running }),
    }
    this.runs = new Runs({ program: this.program, spawn: () => { throw new Error('nothing is started here') }, screen: headless, every: null, watchEvery: null })
  }

  private dir(what: string): string {
    const one = realpathSync(mkdtempSync(join(tmpdir(), `kehikko-antigravity-security-${what}-`)))
    this.made.push(one)
    return one
  }

  private place(space: string): NamedPlace {
    return { epic: space.toLowerCase(), parts: [], kehikko: KEHIKKO, kehikkoName: 'Development' }
  }

  /** A new conversation's id, nothing written: one no other scenario of the run has given a record (they share a scratch home). */
  private newId(title: string): string {
    this.n += 1
    const id = randomUUID()
    this.ids.set(title, id)
    return id
  }

  /** A conversation this computer has, with its record where Antigravity keeps one (`brain/<id>/…`). */
  private conversation(title: string): string {
    const id = this.newId(title)
    learnTitle(id, title)
    const file = transcriptOf(id)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, `${JSON.stringify({ type: 'user', conversationId: id, cwd: this.project, timestamp: new Date().toISOString(), content: title })}\n`)
    this.undo.push(() => rmSync(brainDir(id), { recursive: true, force: true }))
    return id
  }

  id(title: string): string {
    const id = this.ids.get(title)
    if (!id) throw new Error(`no conversation is called ${JSON.stringify(title)} here`)
    return id
  }

  /** The stand-in Kehikot, the only host the module can reach while the scenario runs. */
  private async host(): Promise<AgentBench> {
    if (this.bench) return this.bench
    const door = (method: string, path: string, query: URLSearchParams, body: Record<string, unknown> | null) => answer(method, path, query, body, null)
    this.bench = await AgentBench.open({ manifest: MANIFEST, door, project: this.project } as never)
    return this.bench
  }

  // ------------------------------------------------------------------ the launch key

  kehikotStartsWithKey(): void {
    this.secret = mintLaunchSecret()
    const had = process.env.KEHIKOT_LAUNCH_SECRET
    process.env.KEHIKOT_LAUNCH_SECRET = this.secret
    this.undo.push(() => {
      if (had === undefined) delete process.env.KEHIKOT_LAUNCH_SECRET
      else process.env.KEHIKOT_LAUNCH_SECRET = had
    })
  }

  /** A request to the module's server, mounted as `serve.ts` mounts it: the host's routes first (`before: ADOPT`), then the doors. */
  private async server(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const before = await ADOPT(request.clone(), { url } as never)
    if (before) return before
    const doors = doorsFetch({ manifest: MANIFEST, answer, stream, build: BUILD, page: { title: 'Antigravity', ticket: TICKET }, maxBodyBytes: MOST_READ, ours })
    return (await doors(request)) ?? new Response('not found', { status: 404 })
  }

  async asksForTools(withKey: boolean): Promise<void> {
    const headers: Record<string, string> = { 'content-type': 'application/json', ...(withKey && this.secret ? { authorization: `Bearer ${this.secret}` } : {}) }
    const response = await this.server(new Request(new URL('/mcp', MODULE_ORIGIN), { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) }))
    this.said = { status: response.status, text: await response.text() }
  }

  /** The doors Kehikot hands a conversation, as the module writes them into the session's own folder for Antigravity to start with. */
  async writesDoors(): Promise<void> {
    const doors: SessionDoor[] = [{ module: 'kehikot.notes', name: 'notes', url: doorUrl(HOST_ORIGIN, 'kehikot.notes', 't'.repeat(22)), transport: 'http' }]
    /* Nothing answers for the door's module: its skills are not this scenario's. */
    const kit = await sessionKit(doors, { base: this.dir('config'), personal: [], fetch: (async () => new Response('', { status: 404 })) as unknown as typeof fetch })
    this.doorsFile = join(kit.dir, '.agents', 'mcp_config.json')
  }

  doorsCarryKey(): void {
    const written = JSON.parse(readFileSync(this.doorsFile!, 'utf8')) as { mcpServers: Record<string, { headers?: Record<string, string> }> }
    const servers = Object.entries(written.mcpServers)
    if (!servers.length) throw new Error('the doors file names no door')
    for (const [name, server] of servers) {
      if (server.headers?.Authorization !== `Bearer ${this.secret}`) throw new Error(`the door ${name} does not carry the launch key: ${JSON.stringify(server.headers ?? null)}`)
    }
  }

  doorsOnlyThePersons(): void {
    const file = statSync(this.doorsFile!).mode & 0o777
    const folder = statSync(join(this.doorsFile!, '..')).mode & 0o777
    if (file !== 0o600 || folder !== 0o700) throw new Error(`the doors file is ${file.toString(8)} in a folder ${folder.toString(8)}, not 600 in 700`)
  }

  // ------------------------------------------------------------------ Kehikot's services: find and bring

  /** One the project's record has seen (its hooks reported it), filed under no place: what `bring` takes as the project's. */
  unplaced(title: string): void {
    const id = this.conversation(title)
    const written = sighted(this.project, id, 'hook', Date.now(), title)
    if (!written.ok) throw new Error(written.error)
  }

  placedIn(title: string, space: string): void {
    const id = this.conversation(title)
    const written = assign(this.project, this.place(space), id, { own: true })
    if (!written.ok) throw new Error(written.error)
  }

  /** `bring` through the module's server: `as` is who calls, and with what pass. */
  async brings(title: string, space: string, as: 'nobody' | 'another module' | 'an unminted pass' | 'Kehikot'): Promise<void> {
    const host = await this.host()
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (as === 'another module') Object.assign(headers, { [SERVICE_CALLER_HEADER]: 'kehikot.queue', [SERVICE_PASS_HEADER]: host.host.mintPass() })
    if (as === 'an unminted pass') Object.assign(headers, { [SERVICE_CALLER_HEADER]: HOST_CALLER, [SERVICE_PASS_HEADER]: 'q'.repeat(40) })
    if (as === 'Kehikot') Object.assign(headers, { [SERVICE_CALLER_HEADER]: HOST_CALLER, [SERVICE_PASS_HEADER]: host.host.mintPass() })
    const to = { epic: space.toLowerCase(), parts: [], kehikko: KEHIKKO.key }
    const response = await this.server(new Request(new URL(ROUTES.bring, MODULE_ORIGIN), { method: 'POST', headers, body: JSON.stringify({ project: this.project, session: this.id(title), to, from: null }) }))
    this.said = { status: response.status, text: await response.text() }
  }

  async finds(as: 'nobody' | 'Kehikot'): Promise<void> {
    const host = await this.host()
    const headers: Record<string, string> = { 'content-type': 'application/json', ...(as === 'Kehikot' ? { [SERVICE_CALLER_HEADER]: HOST_CALLER, [SERVICE_PASS_HEADER]: host.host.mintPass() } : {}) }
    const response = await this.server(new Request(new URL(ROUTES.find, MODULE_ORIGIN), { method: 'POST', headers, body: JSON.stringify({ project: this.project, refs: ['#9'] }) }))
    this.said = { status: response.status, text: await response.text() }
  }

  async filedUnder(title: string): Promise<string | null> {
    flushRecord()
    if (!existsSync(join(this.project, '.kehikot'))) return null
    const read = readPlaces(this.project)
    if (!read.ok) throw new Error(read.error)
    const home = homeOf(read.value, this.id(title))
    if (home === null) return null
    for (const space of ['Auth', 'Docs', 'Billing']) if (placeKey(this.place(space)) === home) return space
    return home
  }

  // ------------------------------------------------------------------ /kehikot-here

  private hereNeeds(holds: boolean): HereNeeds {
    return {
      program: this.program,
      showingIn: (path) => this.runs.showingIn(path),
      knownProjects: () => [this.project],
      hostHas: async (folder) => holds && folder === this.project,
      told: (path, assigned) => this.runs.told(path, assigned),
    }
  }

  /** A conversation id nothing has seen: Antigravity does not list it, and this computer has no record of it. */
  stranger(title: string): void {
    this.newId(title)
  }

  /** The person has `space` on screen in an Antigravity container. */
  onScreen(space: string): void {
    const page = `page-${++this.n}-security`
    this.runs.feeds(page)
    this.runs.show(page, { projectPath: this.project, key: placeKey(this.place(space)), place: this.place(space), onScreen: true })
  }

  /** A conversation Antigravity says runs now (an agy process started on it by id), in `folder`. */
  runsIn(title: string, folder: 'the project' | 'elsewhere'): void {
    const id = this.conversation(title)
    const cwd = folder === 'the project' ? this.project : this.dir('elsewhere')
    this.running.push({ session: id, kind: 'interactive', called: 'interactive', handle: null, pid: 4000 + this.n, cwd, startedAt: 1, name: title })
  }

  /**
   * `/kehikot-here` typed in it: the skill posts the conversation's id and the folder its command ran in (`$PWD`,
   * here the project's), both claims. `holds` is whether Kehikot holds the folder as a project.
   */
  async typesHere(title: string, holds = true): Promise<void> {
    this.said = { status: 200, text: await here(this.id(title), '', this.hereNeeds(holds), this.project) }
  }

  // ------------------------------------------------------------------ messaging

  /** A conversation the module launched at the space: its key is on its own door's URL, and issued to Kehikot. */
  async launchedIn(title: string, space: string): Promise<void> {
    const host = await this.host()
    const id = this.conversation(title)
    const written = assign(this.project, this.place(space), id, { own: false })
    if (!written.ok) throw new Error(written.error)
    const token = tokenFor(this.project, id, freshToken)
    if (!token) throw new Error('no key was given')
    host.host.issued.set(token, { module: ID, project: this.project })
    this.keys.set(title, token)
  }

  /** `send_message` through its own door, giving `other`'s key as `placeToken`. */
  async sendsWithKeyOf(title: string, other: string): Promise<void> {
    const host = await this.host()
    await host.call(this.keys.get(title)!, 'send_message', { body: 'hello', placeToken: this.keys.get(other)! })
    this.said = { status: host.answer?.isError ? 400 : 200, text: host.answer?.text ?? '' }
  }

  sentAs(): string | null {
    const sends = this.bench?.host.asked.filter((one) => one.method === 'messages.send') ?? []
    const token = sends.at(-1)?.params.token
    for (const [title, key] of this.keys) if (key === token) return title
    return token === undefined ? null : String(token)
  }

  // ------------------------------------------------------------------ edit guards

  /** The project is a git repository on main, with a linked worktree beside it. */
  repository(worktree: string): void {
    git(this.project, 'init', '-q', '-b', 'main')
    git(this.project, 'commit', '-q', '--allow-empty', '-m', 'start')
    const folder = join(this.dir('worktrees'), worktree)
    git(this.project, 'worktree', 'add', '-q', '-b', worktree, folder)
    this.worktrees.set(worktree, realpathSync(folder))
  }

  guardedBy(why: string): void {
    this.guards = WORKTREES_GUARD(why)
  }

  /** A conversation the module started at the space, with its token: what the tool hook carries. */
  startedIn(title: string, space: string): void {
    const id = this.conversation(title)
    const written = assign(this.project, this.place(space), id, { own: true })
    if (!written.ok) throw new Error(written.error)
    const token = tokenFor(this.project, id, freshToken)
    if (!token) throw new Error('no token was given')
    this.keys.set(title, token)
  }

  /** Where a file is: in the main checkout, in a worktree, or outside any checkout. */
  private fileIn(where: string, file: string): string {
    if (where === 'the main checkout') return join(this.project, file)
    if (where === 'outside any checkout') return join(this.dir('scratch'), file)
    const worktree = this.worktrees.get(where.replace(/^the worktree /, '').replace(/^"|"$/g, ''))
    if (!worktree) throw new Error(`no ${where} here`)
    return join(worktree, file)
  }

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
      {
        program: this.program,
        startedOf: (asked) => (asked === token ? { projectPath: this.project, projectId: null, place: this.place('Auth') } : null),
        host: async () => ({ doors: [], modules: [], absent: [], messages: null, guards: this.guards }) as never,
        keptGuards: () => null,
        keepGuards: () => {},
      },
    )
    const denied = said !== null && typeof said === 'object' && 'decision' in said && said.decision === 'deny'
    this.said = { status: denied ? 403 : 200, text: said ? JSON.stringify(said) : '' }
  }

  async end(): Promise<void> {
    /* What the module holds is on disk before its project goes. */
    flushRecord()
    await this.bench?.close()
    for (const one of this.undo.reverse()) await one()
    for (const one of this.made) rmSync(one, { recursive: true, force: true })
  }
}
