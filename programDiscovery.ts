import { execFile } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { askedHosts, LAUNCH_SECRET_ENV, launchKeyOf, personEnv } from 'kehikot-module-protocol/serve'
import { SPACE_RUN_MODES } from './settings.ts'
import { type Found, type Able } from './programTypes.ts'

/* ------------------------------------------------------------------------ *
 * The Antigravity CLI
 * ------------------------------------------------------------------------ */

export const BINARY = 'agy'

/** The home folder as the environment names it, which is what the program itself goes by. */
export function home(env: NodeJS.ProcessEnv = process.env): string {
  return env.HOME || homedir()
}

/**
 * Where the CLI keeps what it knows: `~/.gemini/antigravity-cli` (its "app data dir" in the hooks
 * docs). Read, never written, and only for one thing: whether a conversation has a folder there
 * (`brain/<id>/`), where its transcript lives. A test points HOME at a scratch folder.
 */
export function agyHome(env: NodeJS.ProcessEnv = process.env): string {
  return join(home(env), '.gemini', 'antigravity-cli')
}

/** The places an install usually lands that a thin PATH leaves out: the vendor's installer's (`~/.local/bin`), Homebrew's and Bun's. */
/**
 * A place outside the home folder (Homebrew's prefixes). `KEHIKOT_ANTIGRAVITY_ROOT` puts them under a folder of
 * its own, so a test looks in places that are empty rather than in this machine's real Homebrew (the home
 * folder is already the test's own). Unset, as it is in the app, they are the real places.
 */
function onThisMachine(env: NodeJS.ProcessEnv, path: string): string {
  const root = env.KEHIKOT_ANTIGRAVITY_ROOT ?? process.env.KEHIKOT_ANTIGRAVITY_ROOT
  return root ? join(root, path) : path
}

function usualDirs(env: NodeJS.ProcessEnv): string[] {
  const at = home(env)
  return [join(at, '.local', 'bin'), onThisMachine(env, '/opt/homebrew/bin'), onThisMachine(env, '/usr/local/bin'), join(at, '.bun', 'bin')]
}

/** PATH with the usual places added after it, so `curl` and `bash` are found under the desktop app's thin one. */
export function installPath(env: NodeJS.ProcessEnv): string {
  const dirs = [...(env.PATH ?? '').split(delimiter).filter(Boolean), ...usualDirs(env), '/usr/bin', '/bin']
  return [...new Set(dirs)].join(delimiter)
}

export function runnable(file: string): boolean {
  try {
    if (!statSync(file).isFile()) return false
    accessSync(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

export function find(env: NodeJS.ProcessEnv = process.env): Found {
  const looked: string[] = []
  const usual = usualDirs(env)
  const dirs = [...(env.PATH ?? '').split(delimiter).filter(Boolean), ...usual]
  for (const dir of dirs) {
    if (looked.includes(dir)) continue
    looked.push(dir)
    const file = join(dir, BINARY)
    if (runnable(file)) return { file, looked, usual }
  }
  return { file: null, looked, usual }
}

/**
 * What `supports` needs of `agy --help`, as 1.4.12 prints it (checked, not written from memory):
 *
 *     --add-dir        Add a directory to the workspace (repeatable) (default [])
 *     --conversation   Resume a previous conversation by ID
 *     --settings       Settings for this session only, never saved: a JSON object of settings.json keys, inline or as a file path
 */
const NEEDS: readonly { said: string; test: RegExp }[] = [{ said: '--conversation', test: /--conversation\b/ }]
const ADD_DIR = /--add-dir\b/
const SETTINGS_FLAG = /--settings\b/

/**
 * Protocol 2.126.0: how a conversation that only reads is run, on every start and resume, last on the line so the
 * project's own mode setting cannot widen it (a flag given twice is the last one). Antigravity's own plan mode, in which it
 * reads and plans and edits nothing, and its sandbox, which puts terminal restrictions on every command it runs. What it
 * does not do: keep the PERSON from leaving plan mode in its own terminal (Shift+Tab) — that is the person's act, never
 * the agent's. Its MCP tools are held by Kehikot's doors (only tools that read are listed to it). From the help:
 *
 *     --mode      Set the agent execution mode for this session (accept-edits, auto, plan)
 *     --sandbox   Run in a sandbox with terminal restrictions enabled
 */
const READS = [/--mode\b[^\n]*\bplan\b/, /--sandbox\b/]
export const READ_ONLY_ARGS = ['--mode', 'plan', '--sandbox'] as const

/**
 * The modes a copy's help lists for `--mode`. From the help of agy 1.5.28, installed on 2026-12-10:
 *
 *     --mode      Set the agent execution mode for this session (accept-edits, auto, plan)
 *
 * None for a help without them.
 */
export function agentModes(help: string): string[] {
  const listed = /--mode\b[^\n(]*\(([^)\n]*)\)/.exec(help)?.[1] ?? ''
  return listed
    .split(',')
    .map((one) => one.trim())
    .filter((one) => /^[a-z][a-z-]{0,31}$/.test(one))
}

/**
 * `--mode <mode>` for a conversation Kehikot started for a space (`spaceRunMode` in settings.ts): only `auto` or
 * `accept-edits` (`SPACE_RUN_MODES`), and only when this copy lists it. Nothing for the person's own default, for a mode
 * this copy does not list, or for anything else a hand-edited file may name. `--dangerously-skip-permissions`, which
 * approves every request, is never passed. The docs (antigravity.google/docs/cli/modes, /docs/sandbox): `auto` "enables
 * the terminal sandbox automatically"; workspace edits and sandboxed commands run without asking, a command that must
 * leave the sandbox runs without asking when the CLI judges it safe, and an irreversible one still asks. `accept-edits`
 * "still asks before running terminal commands".
 */
export function spaceRunFlags(mode: string, able: Pick<Able, 'modes'>): string[] {
  if (!(SPACE_RUN_MODES as readonly string[]).includes(mode) || !able.modes?.includes(mode)) return []
  return ['--mode', mode]
}

const able = new Map<string, Able>()

/**
 * What the program prints for a command that only answers, read through a real pipe, whole.
 * Standard input closed; `''` for anything that went wrong.
 */
function answered(file: string, args: readonly string[], env?: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((done) => {
    const child = execFile('/bin/sh', ['-c', '"$0" "$@" </dev/null 2>&1 | /bin/cat', file, ...args], { timeout: 8000, maxBuffer: 16 * 1024 * 1024, ...(env ? { env } : {}) }, (error, stdout) =>
      done(error ? '' : String(stdout ?? '')),
    )
    child.on('error', () => done(''))
  })
}

/**
 * Whether this copy has what is used, asked once per binary per build. A copy whose help cannot be
 * read at all is NOT called too old: nothing was learned, and nothing extra is passed either.
 */
export async function supports(file: string): Promise<Able> {
  let stamp = file
  try {
    stamp = `${file}@${statSync(file).mtimeMs}`
  } catch {
    /* Gone between being found and being asked. */
  }
  const known = able.get(stamp)
  if (known) return known
  const help = await answered(file, ['--help'], environment())
  let said: Able
  if (!help) said = { ok: true, missing: null, tells: false, lists: true, names: false, configures: false, plugins: false, backgrounds: false, settings: false, reads: false, modes: [] }
  else {
    const missing = NEEDS.find((one) => !one.test.test(help))?.said ?? null
    const kit = ADD_DIR.test(help)
    said = { ok: missing === null, missing, tells: kit, lists: true, names: false, configures: kit, plugins: kit, backgrounds: false, settings: SETTINGS_FLAG.test(help), reads: READS.every((one) => one.test(help)), modes: agentModes(help) }
  }
  able.set(stamp, said)
  return said
}

/**
 * The variables an Antigravity process exports to the commands it runs (found in the CLI). A module
 * started from inside one would hand them on, and the session opened here would believe it was a
 * tool call of another conversation.
 */
const NESTED = [
  'ANTIGRAVITY_CONVERSATION_ID',
  'ANTIGRAVITY_PROJECT_ID',
  'ANTIGRAVITY_PERM_GRANTS',
  'ANTIGRAVITY_CSRF_TOKEN',
  'ANTIGRAVITY_LS_ADDRESS',
  'ANTIGRAVITY_CONTROL_OUT',
  'ANTIGRAVITY_SIDECAR_UI_TOKEN',
  'ANTIGRAVITY_SIDECAR_WEB_PORT',
]

/**
 * A session's environment: the person's (`personEnv`, without the host's own `bun` this module was
 * started with first on its PATH and `BUN_BE_BUN`), without the variables of an Antigravity process
 * it was started inside — and with the CLI asked to say its state over OSC 7501
 * (`AGY_CLI_OSC7501=on`, for a terminal that "supports it but doesn't answer the check": this
 * module reads the reports off the pty, and the screen ignores them). `brief` keeps the pending
 * command or question out of the reports: only the state is read.
 */
export function environment(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = personEnv(env)
  for (const name of NESTED) delete out[name]
  /* The launch key, for the session's hook scripts and env-var door configs: the one this module was started
     with, else the host's (`launchKeyOf`, as `launchKey` in doorConfig.ts), so a session started before the host
     asks for it still carries it once it does. None from a host that keeps none. */
  const key = launchKeyOf(askedHosts(env)[0], env)
  if (key) out[LAUNCH_SECRET_ENV] = key
  out.AGY_CLI_OSC7501 = 'on'
  out.AGY_CLI_OSC7501_MESSAGES = 'brief'
  return out
}
