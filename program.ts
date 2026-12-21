import { topOf } from 'kehikot-agent-kit/serve/top'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { type Install, type HookEvent, type State, type HookGroup, type Running, type Active, type Program } from './programTypes.ts'
import { installPath, BINARY, runnable, READ_ONLY_ARGS, spaceRunFlags, find, supports, environment } from './programDiscovery.ts'
import { SESSION_ID, settled, lineageOf, sessions } from './programSessions.ts'
export { type Found, type Able, type Backgrounded, type Active, type ActiveStatus, type Running, type State, STATES, type Recorded, type Install, type HookGroup, type Program, type HookEvent } from './programTypes.ts'
export { home, agyHome, READ_ONLY_ARGS, agentModes, spaceRunFlags } from './programDiscovery.ts'
export { brainDir, transcriptOf, recordFile, LABEL_CHARS, learnTitle, titleOf, headOf, learnSession, learnedSession, vouch, lineageOf, folderOfRecord, hasRecord } from './programSessions.ts'

/** A place's name: one line, no control characters, never starting with a dash, short (the agent kit's). */
export { sessionName } from 'kehikot-agent-kit/serve/names'

/* ------------------------------------------------------------------------ *
 * How it is installed
 * ------------------------------------------------------------------------ */

/**
 * How the Antigravity CLI is installed, from the vendor's own page.
 *
 *   Source: https://antigravity.google/docs/getting-started?tab=cli — macOS and Linux:
 *   `curl -fsSL https://antigravity.google/cli/install.sh | bash`, which puts `agy` in
 *   `~/.local/bin`. No Homebrew formula or npm package is documented. Read 2026-10-31.
 *
 * It needs no admin rights. It is DATA: nothing in this file runs it — `live.ts` does, in a pty the
 * person is looking at, and only after a press in the page. Signing in is the CLI's own first
 * screen afterwards.
 */
const SOURCE = 'https://antigravity.google/docs/getting-started?tab=cli'
const CHECKED = '2026-10-31'
const LINE = 'curl -fsSL https://antigravity.google/cli/install.sh | bash'

export function installFor(_env: NodeJS.ProcessEnv = process.env): Install {
  return { line: LINE, lands: '~/.local/bin', source: SOURCE, checked: CHECKED }
}

/** The install command, or the stand-in a test names (`KEHIKOT_ANTIGRAVITY_INSTALL_LINE`, from the environment of whoever started this server). */
function install(env: NodeJS.ProcessEnv = process.env): Install {
  const said = env.KEHIKOT_ANTIGRAVITY_INSTALL_LINE
  const chosen = installFor(env)
  return said ? { ...chosen, line: said } : chosen
}

function installEnvironment(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return { ...env, PATH: installPath(env) }
}

/* eslint-disable-next-line no-control-regex */
const ESCAPES = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g

/** Terminal output as plain text. */
export function plain(output: string): string {
  return output.replace(ESCAPES, '').replace(/\r/g, '')
}

/** Whether the installer failed for lack of permission to write where it was asked to. */
export function deniedWrite(output: string): boolean {
  return /\bEACCES\b|permission denied/i.test(plain(output))
}

/**
 * What the person is told when the installer ended and no binary was found: plain words and the
 * next step, never a stack. The whole output stays in the terminal ("See the log").
 */
function explain(output: string, exitCode: number, ran: string): string {
  const text = plain(output)
  if (exitCode === 0) return 'The installer finished, but agy was not found afterwards. See the log.'
  if (deniedWrite(text)) return `The installer can't write where it was asked to. Check that ~/.local/bin is yours, or install the Antigravity CLI another way: ${SOURCE}`
  if (exitCode === 127 || /(curl|bash): (command )?not found/i.test(text)) return `curl or bash was not found. Install the Antigravity CLI from ${SOURCE}.`
  if (/could not resolve host|failed to connect|timed out/i.test(text)) return `The installer could not be downloaded. Check the connection, then try again, or run ${ran} in a terminal.`
  return `The installer exited with ${exitCode}. See the log, or run ${ran} in a terminal.`
}
export const HOOK_EVENTS: readonly HookEvent[] = ['SessionStart', 'PreInvocation', 'PostInvocation', 'PreToolUse', 'PostToolUse', 'Stop']
/** The events whose handlers sit in a group with a `matcher` (the others are a flat list). */
const GROUPED = new Set<HookEvent>(['PreToolUse', 'PostToolUse'])

/**
 * What each report means. `AskUser` is this module's own name for `PreToolUse` of the CLI's
 * question tool (`ask_question`), which puts a question on screen and waits. `Osc*` are the states
 * the CLI writes over OSC 7501 (`oscEvent`). A question asked in prose is a turn that ended,
 * `finished` like any other.
 */
const SIGNALS: Record<string, State> = {
  PreInvocation: 'working',
  PostToolUse: 'working',
  AskUser: 'needs-you',
  Confirm: 'needs-you',
  Stop: 'finished',
  OscWorking: 'working',
  OscBlocked: 'needs-you',
  OscDone: 'finished',
}

/** The events `tell.sh` is run at, each under its event, and the word it says. */
export const TELLS: readonly { event: HookEvent; matcher?: string; says: string }[] = [
  { event: 'SessionStart', says: 'SessionStart' },
  { event: 'PreInvocation', says: 'PreInvocation' },
  { event: 'PreToolUse', matcher: '^ask_question$', says: 'AskUser' },
  { event: 'PostToolUse', matcher: '*', says: 'PostToolUse' },
  { event: 'Stop', says: 'Stop' },
]

/**
 * A session's `hooks.json` (the CLI's format: top-level keys are hook NAMES, each holding events;
 * PreToolUse and PostToolUse take groups of `{ matcher, hooks }`, the others a flat list of
 * handlers). One name, this module's, so `/hooks` shows whose they are.
 */
export function hooksJson(groups: readonly HookGroup[]): string {
  const events: Partial<Record<HookEvent, unknown[]>> = {}
  for (const group of groups) {
    if (!group.commands.length) continue
    const handlers = group.commands.map((one) => ({ type: 'command', command: one.command, timeout: Math.max(1, Math.min(60, Math.trunc(one.timeout))) }))
    const list = (events[group.event] ??= [])
    if (GROUPED.has(group.event)) list.push({ matcher: group.matcher ?? '*', hooks: handlers })
    else list.push(...handlers)
  }
  return `${JSON.stringify({ kehikot: events }, null, 2)}\n`
}

/**
 * The event an OSC 7501 report stands for, or null. A report is `ESC ] 7501 ; key=value:… ST`
 * (the Program Status Protocol: `state` is idle, working, done, blocked, error or clear; `kind`, with
 * blocked, is permission, question or auth). `idle` is a session at its prompt (`OscIdle`: where it
 * is, never a turn's state — live.ts), and `clear` takes a record away. An `id` names a child record (a subagent's): only the
 * root record is the session.
 */
export function oscEvent(body: string): string | null {
  const pairs = new Map<string, string>()
  for (const pair of body.split(':')) {
    const at = pair.indexOf('=')
    if (at <= 0) continue
    pairs.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim())
  }
  if (pairs.has('id')) return null
  switch (pairs.get('state')) {
    case 'idle':
      return 'OscIdle'
    case 'working':
      return 'OscWorking'
    case 'blocked':
      return 'OscBlocked'
    case 'done':
    case 'error':
      return 'OscDone'
    default:
      return null
  }
}

/* eslint-disable-next-line no-control-regex */
const OSC = /\u001b\]7501;([^\u0007\u001b]{1,4096})(?:\u0007|\u001b\\)/g
const OSC_START = '\u001b]7501;'

/**
 * The OSC 7501 reports in a chunk of the pty's output, as events, in order. A report split across
 * two chunks is read when its end arrives: `carry` is what is kept of the last chunk.
 */
export function oscEvents(chunk: string, carry = ''): { events: string[]; carry: string } {
  const text = carry + chunk
  if (!text.includes('\u001b]')) return { events: [], carry: '' }
  const events: string[] = []
  let end = 0
  for (const match of text.matchAll(OSC)) {
    const said = oscEvent(match[1]!)
    if (said) events.push(said)
    end = match.index! + match[0].length
  }
  const rest = text.slice(end)
  const open = rest.lastIndexOf(OSC_START)
  const partial = open >= 0 ? rest.slice(open) : /\u001b(?:\](?:7(?:5(?:0(?:1)?)?)?)?)?$/.exec(rest)?.[0] ?? ''
  return { events, carry: partial.length < 4200 ? partial : '' }
}

/* ------------------------------------------------------------------------ *
 * Which process holds which conversation
 * ------------------------------------------------------------------------ */

/** `ps -axo pid=,args=` output: the agy processes started on a conversation by id (`--conversation <id>`). */
export function readPs(text: string): Map<number, string> {
  const out = new Map<number, string>()
  for (const raw of text.split('\n')) {
    const said = /^\s*(\d+)\s+(\S+)(.*)$/.exec(raw)
    if (!said) continue
    const pid = Number(said[1])
    if (!Number.isSafeInteger(pid) || pid <= 1) continue
    if (said[2]!.split('/').pop() !== BINARY) continue
    const id = /(?:^|\s)--conversation(?:\s+|=)([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\s|$)/.exec(said[3]!)?.[1]
    if (id) out.set(pid, id)
  }
  return out
}

/** `lsof -F pn` output for `-d cwd`: each process's working folder. */
export function readCwds(text: string): Map<number, string> {
  const out = new Map<number, string>()
  let pid: number | null = null
  for (const raw of text.split('\n')) {
    if (raw.startsWith('p')) {
      const n = Number(raw.slice(1))
      pid = Number.isSafeInteger(n) && n > 1 ? n : null
    } else if (raw.startsWith('n') && pid !== null && !out.has(pid)) out.set(pid, raw.slice(1))
  }
  return out
}

/** The ps and lsof this machine has, by full path, so that nothing a project puts on PATH is run in their place. */
const PS = ['/bin/ps', '/usr/bin/ps']
const LSOF = ['/usr/sbin/lsof', '/usr/bin/lsof']

function ran(file: string, args: readonly string[], okCodes: readonly number[] = [0]): Promise<string | null> {
  return new Promise((done) => {
    execFile(file, args, { timeout: 5000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
      if (!error) return done(String(stdout ?? ''))
      const code = (error as { code?: unknown }).code
      done(typeof code === 'number' && okCodes.includes(code) ? String(stdout ?? '') : null)
    })
  })
}

/**
 * Every conversation an agy process holds now, as far as can be seen: the ones started with
 * `--conversation <id>` (by this module, or by a person resuming one in a terminal). A conversation
 * opened another way (`agy -c`, `/resume` typed in a session) is not seen — the CLI keeps no lock
 * that says so. `ps` and `lsof` read; nothing is started. A failure is `failed`, never an empty list.
 */
async function active(_file: string): Promise<Running> {
  const ps = PS.find(runnable)
  if (!ps) return { known: false, why: 'failed' }
  const text = await ran(ps, ['-axo', 'pid=,args='])
  if (text === null) return { known: false, why: 'failed' }
  const held = readPs(text)
  if (held.size === 0) return { known: true, active: [] }
  const lsof = LSOF.find(runnable)
  const cwds = lsof ? readCwds((await ran(lsof, ['-w', '-a', '-d', 'cwd', '-F', 'pn', '-p', [...held.keys()].slice(0, 256).join(',')], [1])) ?? '') : new Map<number, string>()
  const out: Active[] = []
  for (const [pid, session] of held) {
    out.push({ session, kind: 'interactive', called: 'an Antigravity CLI process', handle: null, pid, cwd: cwds.get(pid) ?? '', startedAt: null, name: '', state: null, status: null })
  }
  return { known: true, active: out }
}

/* ------------------------------------------------------------------------ *
 * The arguments
 * ------------------------------------------------------------------------ */

/**
 * A new session: no arguments of its own — the CLI chooses the id — but, for a task Kehikot starts
 * (`agent.tasks`, adopt.ts), its brief as the first prompt (`-i`), as a resumed one is given the restart sentence. Its folder and settings
 * (`kitArgs`) are added by whoever starts it.
 *
 * ## Why not in the background
 *
 * The CLI's `remote-control` daemon serves sessions to other devices, not to a terminal that
 * attaches; a session started here is a child of this module's process and ends with it, and the
 * next open of its place resumes it by id.
 */
const fresh = (_id?: string, _name?: string, said?: string): string[] => (said && !said.startsWith('-') ? ['-i', said] : [])

/** A recorded session, with a sentence of this module's own as its first prompt when there is one (`-i`: "run an initial prompt interactively and continue the session"). */
const resume = (id: string, _name?: string, said?: string): string[] => {
  if (!SESSION_ID.test(id)) throw new Error('that is not a session id')
  return ['--conversation', id, ...(said && !said.startsWith('-') ? ['-i', said] : [])]
}

/** The session's own folder as a workspace root, and its one-run settings. */
const kitArgs = (kitDir: string, settingsFile: string | null): string[] => ['--add-dir', kitDir, ...(settingsFile ? ['--settings', settingsFile] : [])]

export const PROGRAM: Program = {
  readOnly: () => [...READ_ONLY_ARGS],
  permits: spaceRunFlags,
  name: 'Antigravity',
  binary: BINARY,
  find,
  supports,
  newId: () => randomUUID(),
  isId: (id) => SESSION_ID.test(id),
  fresh,
  resume,
  settled,
  topOf: (projectPath, id) => topOf(id, (one) => lineageOf(projectPath, one)),
  sessions,
  install,
  installEnvironment,
  explain,
  environment,
  kitArgs,
  signal: (event) => (Object.hasOwn(SIGNALS, event) ? SIGNALS[event]! : null),
  active,
}
