import { type Top } from 'kehikot-agent-kit/serve/top'

/**
 * The contract for one agent. program.ts assembles the implementation from
 * programDiscovery.ts (finding and checking the CLI) and programSessions.ts
 * (reading its conversations), and supplies launch and installation details.
 *
 * What a program has to answer, and it is the whole list:
 *
 *  1. **Where is the binary?** (`find`) The desktop app starts modules with a thin PATH.
 *  2. **Can this copy do what is asked of it?** (`supports`), read off `agy --help`.
 *  3. **How is a new session started, and how is one resumed?** (`fresh`, `resume`) As argv.
 *  4. **Does a session exist yet, and under which id?** (`settled`) The CLI chooses a new
 *     conversation's id itself; the session's own hooks and status line name it (`learnSession`).
 *  5. **Which sessions does it hold for a folder?** (`sessions`) Only the ones this module knows.
 *  6. **How is it installed?** (`install`)
 *  7. **Can it say what it is doing?** (`TELLS`, `signal`, `oscEvent`) Its lifecycle hooks, and
 *     the terminal status it writes over OSC 7501.
 *  8. **Is a session already open in another process?** (`active`) Asked of `ps`, for the `agy`
 *     processes started on a conversation by id.
 *
 * ## What is never here
 *
 * A prompt of anybody's but the person's: the person types. The one sentence this module ever
 * sends is its own, fixed, to a conversation a restart cut off mid-turn, when the person opens it
 * again, behind a setting they can turn off (`RESUME_LINE` in live.ts). The one other first prompt
 * is a brief Kehikot itself starts a NEW conversation with, for a task the person approved
 * (`agent.tasks`, adopt.ts): only the host's own server can ask for it (`vouchHost`). And no flag that widens
 * what the program may do unless the person chose it: never `--dangerously-skip-permissions`; a
 * session the person opens never gets `--mode auto`. A session opened here has exactly the
 * permissions `agy` would have in any terminal in that folder, but for the mode the person chose in
 * Settings (settings.ts). The one exception, also the person's choice: a conversation Kehikot starts
 * for a space runs in the mode they picked for those ("Permission mode for runs that spaces start",
 * `permits`: `auto` by default, which turns the CLI's sandbox on, or `accept-edits`), at every start
 * and resume, and only when this copy's help lists that mode. One that only reads is held to reading
 * (`readOnly`), and that wins.
 *
 * ## Every command line this module ever runs, and it is the whole list
 *
 *     agy --help                                               once per binary: which flags it has
 *     agy [--conversation <id>] [-i <line>] --add-dir <kit> [--settings <file>] [--add-dir <folder>]... [--model m] [--effort e] [--mode m]
 *     ps -axo pid=,args=                                       which agy process holds which conversation: reads
 *     lsof -a -d cwd -F pn -p <pids>                           the folder each of those runs in: reads
 *
 * `--add-dir <kit>` makes the session's own folder a workspace root, and the CLI reads `.agents/`
 * at every workspace root (the docs' "Customization discovery"): its hooks (`.agents/hooks.json`),
 * its MCP doors (`.agents/mcp_config.json`) and its skills (`.agents/skills/<name>/SKILL.md`).
 * `--settings <file>` is "settings for this session only, never saved" (`agy --help`): it carries
 * the status line that reports the session's context. Nothing in `~/.gemini` is written.
 *
 * It is started in its project's folder (the pty's working directory), which makes the project its
 * workspace: the CLI reads workspace files without asking and asks for each file outside it (the
 * docs' Permissions page). Each `--add-dir <folder>` after the kit is one of the project's "Other
 * folders sessions may work in" (folders.ts `extraFolders`), the person's own list.
 *
 * Checked against `agy --help` of 1.4.12 and the docs at antigravity.google/docs (read
 * 2026-10-31). The CLI was not run with an account: the tests run a stand-in (test/stand-in/agy).
 */

export interface Found {
  /** The binary, absolute, or null when no candidate is an executable file. */
  file: string | null
  /** Every directory looked in, in the order it was looked in. */
  looked: string[]
  /** The ones among them that are not from PATH: the usual places an install lands. */
  usual: string[]
}

export interface Able {
  ok: boolean
  /** What this copy lacks, for the sentence on screen. Null when ok, or when nothing could be told. */
  missing: string | null
  /** Whether this copy reads a session's hooks from a folder given for one process (`--add-dir`): how a session says what it is doing. */
  tells: boolean
  /** Whether this copy can be asked which process holds a conversation. */
  lists: boolean
  /** Whether this copy takes a display name for a session. The CLI does not. */
  names?: boolean
  /** Whether this copy takes MCP servers for one process (`--add-dir`'s `.agents/mcp_config.json`): how a session is given its place. */
  configures?: boolean
  /** Whether a session can be given this module's skills: they live in the same folder as its hooks, so with `tells`. */
  plugins?: boolean
  /** Whether this copy runs a session in the background that outlives this process. Not here (see `fresh`). */
  backgrounds?: boolean
  /** Whether this copy can be held to reading (`--mode` with `plan`, and `--sandbox`): what a conversation that only reads is run with (`readOnly`, protocol 2.126.0). */
  reads?: boolean
  /** Whether this copy takes settings for one process (`--settings`): how its status line is given. */
  settings?: boolean
  /** The modes this copy's `--mode` lists, as its help spells them: what `permits` may pass. */
  modes?: string[]
}

/** A session started or woken in the background, or why not. Never, here: the type stays for the interface. */
export type Backgrounded = { ok: true; handle: string; active: Active } | { ok: false; why: string }

/** One conversation a process holds now. */
export interface Active {
  session: string
  /** Always `interactive` here: nothing the CLI runs can be attached to. */
  kind: 'background' | 'interactive' | 'other'
  called: string
  /** What `attach` would take. Null: the CLI has no attach. */
  handle: string | null
  pid: number | null
  cwd: string
  startedAt: number | null
  name: string
  state?: State | null
  status?: ActiveStatus | null
}

export type ActiveStatus = 'idle' | 'busy' | 'waiting' | 'shell'

export type Running = { known: true; active: Active[] } | { known: false; why: 'too-old' | 'failed' }

/** What a session is doing, as far as its program says. */
export type State = 'working' | 'needs-you' | 'finished'
export const STATES: readonly State[] = ['working', 'needs-you', 'finished']

/** One session as the program's own records describe it. */
export interface Recorded {
  id: string
  /** What the session is called: the CLI's own title for it, one line, cut short. `''` when none is known. */
  label: string
  firstPrompt?: string
  lastPrompt?: string
  prs?: { number: number; url: string }[]
  /** The sessions this conversation was carried on in. The CLI resumes a conversation under its own id, so none. */
  next?: string[]
  /** When the record last grew, in milliseconds. */
  lastActive: number
}

export interface Install {
  line: string
  lands: string
  source: string
  checked: string
}

/** One group of hook handlers for one event: every command runs, in order. */
export interface HookGroup {
  event: HookEvent
  /** A regex the CLI matches against the tool name, for PreToolUse and PostToolUse only. */
  matcher?: string
  commands: { command: string; timeout: number }[]
}

export interface Program {
  name: string
  binary: string
  find(env?: NodeJS.ProcessEnv): Found
  supports(file: string): Promise<Able>
  newId(): string
  isId(id: string): boolean
  /** A new session; `line`, when said, is its first prompt (`agent.tasks`: the host's brief). */
  fresh(id: string, name?: string, line?: string): string[]
  resume(id: string, name?: string, line?: string): string[]
  /** Protocol 2.126.0: the flags that hold a run to reading, added to every start and resume of a conversation that only reads. */
  readOnly?(): string[]
  /**
   * The flags that run a conversation Kehikot started for a space in the mode the person chose for those
   * (`spaceRunMode`): none for their own default, and none for a mode this copy does not list (`Able.modes`).
   */
  permits?(mode: string, able: Pick<Able, 'modes'>): string[]
  settled(projectPath: string, id: string, since: number): Promise<string | null>
  /** The top-level conversation a recorded id belongs to (the kit's sub-agent rule, `topOf`): a sub-agent's is opened as its parent's; `orphan` when that is not here. */
  topOf(projectPath: string, id: string): Promise<Top | null>
  sessions(projectPath: string, also?: readonly string[]): Promise<Recorded[]>
  install(env?: NodeJS.ProcessEnv): Install
  /** The environment the installer runs in: the one given, with the usual places added to PATH. */
  installEnvironment(env?: NodeJS.ProcessEnv): NodeJS.ProcessEnv
  /** What to tell the person when the installer ended without a binary: plain words and the next step. */
  explain(output: string, exitCode: number, ran: string, env?: NodeJS.ProcessEnv): string
  environment(env?: NodeJS.ProcessEnv): NodeJS.ProcessEnv
  /** The arguments that give one process its own folder (hooks, doors, skills) and its one-run settings. */
  kitArgs(kitDir: string, settingsFile: string | null): string[]
  signal(event: string): State | null
  /** Enter right after a backslash is a new line of the prompt and sends nothing. Absent: it sends. */
  escapedEnter?: true
  active(file: string, env?: NodeJS.ProcessEnv): Promise<Running>
}

/* ------------------------------------------------------------------------ *
 * What it says it is doing: its hooks, and OSC 7501
 * ------------------------------------------------------------------------ */

/**
 * The CLI's hook events (the hooks docs, and the reference built into `agy` 1.4.12):
 *
 *     SessionStart     once, when a new conversation starts, before its first model call
 *     PreInvocation    before each model call
 *     PostInvocation   after each model call
 *     PreToolUse       before a tool runs (matcher: the tool's name)
 *     PostToolUse      after it ran
 *     Stop             when the execution loop ends: the turn is over
 *
 * No event when a permission prompt is drawn, and none for a subagent: the first comes from OSC
 * 7501 (`blocked`, `kind=permission`), the second not at all — though starting one is a tool
 * (`invoke_subagent`), which `PreToolUse` sees (`guard.sh`, protocol 2.61.0).
 */
export type HookEvent = 'SessionStart' | 'PreInvocation' | 'PostInvocation' | 'PreToolUse' | 'PostToolUse' | 'Stop'
