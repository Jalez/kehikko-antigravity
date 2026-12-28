import { fileConversation, retryFiling, launchOf, filedPlace, type EditFiles, type GuardCache, checkedEvent, mainContext, sessionGuards, conversationNotes, named as namedPlace, notesPlace, whereNow as resolvePlace } from 'kehikot-agent-kit/record/context-place'
import { checkPosting, type Posting, type PostingAsked } from 'kehikot-agent-kit/serve/posting'
import { spaceOf } from 'kehikot-agent-kit/page/place'
import { subSpacesNote } from 'kehikot-agent-kit/serve/sub-spaces'
import { homedir } from 'node:os'
import { checkToolCall, checkoutOf } from 'kehikot-module-protocol/serve'
import { guardSays, toolReading, subagentNotes, type PlacedGuard, type WorkQueue } from 'kehikot-module-protocol'
import { placeKey } from './place.ts'
import { folderOf, postingPort } from './posting.ts'
import { kitSkills, skillsText } from './skills.ts'
import { PLACE_TOKEN, born, byToken, homeOf, isPlaceless, placeAt, projectRoot, readPlaces, readSettings, type NamedPlace, type Places } from './record.ts'
import { unguardedSaid } from './workQueue.ts'
import { type ContextNeeds, FILE_TRIES, FILE_EVERY, type HookAnswer, EVENTS, readTold, SELF, type Said, SAID_CHANGES, writeTold, answerOf, type Started } from './contextHistory.ts'
export { type Started, type ContextNeeds, type ContextEvent, type HookAnswer, answerOf, type Told, type Said, SELF, RESEARCH_LINE, readTold, boardToldOf, toldWords } from './contextHistory.ts'

/** A place filed under a key, with the names the record and the place it was started at know it by. */
function named(key: string, places: Places, started: NamedPlace): NamedPlace | null {
  return namedPlace(key, places, started, placeAt, placeKey)
}

/**
 * File a conversation this module started under the place it was started at, when the record
 * files it nowhere and nobody said otherwise (see "The filing"). True when nothing is left to file:
 * filed now, or a sub-agent's thread whose conversation is filed already.
 */
export async function autoFile(projectPath: string, place: NamedPlace, said: string, token: string, needs: ContextNeeds, placeless = false): Promise<boolean> {
  return fileConversation({
    projectPath, place, said, token, read: readPlaces(projectPath), needs, byToken, placeKey, born, homeOf, isPlaceless,
    settled: () => needs.program.settled(projectPath, said, 0),
    current: () => true,
    placeless: () => placeless, prefix: 'antigravity', command: '/kehikot-here',
  })
}

/** File it now, or a moment later while Antigravity writes its record of the prompt just sent. */
async function fileSoon(projectPath: string, place: NamedPlace, session: string, token: string, needs: ContextNeeds, left = FILE_TRIES, placeless = false): Promise<void> {
  if (await autoFile(projectPath, place, session, token, needs, placeless)) return
  retryFiling(readPlaces(projectPath), session, left, needs, homeOf,
    () => fileSoon(projectPath, place, session, token, needs, left - 1, placeless), FILE_EVERY)
}

/**
 * Answer one hook: file the conversation where it was started if it belongs nowhere yet, and say
 * what it is to be told — everything at a start, what changed at a prompt, or nothing (null).
 */
export async function context(asked: { event: string; session: string; token: string | null }, needs: ContextNeeds): Promise<HookAnswer | null> {
  const checked = checkedEvent(asked, EVENTS, needs.program, PLACE_TOKEN)
  if (!checked) return null
  const { event, session, token } = checked
  const launch = launchOf(token, needs, projectRoot)
  if (!launch) return null
  const { started, projectPath } = launch

  /* A prompt was sent: the conversation exists, or is about to. A start of one the record holds already (resumed, woken) is filed at once. */
  if (event === 'PreInvocation') await fileSoon(projectPath, started.place, session, token, needs, FILE_TRIES, started.placeless === true)
  else await autoFile(projectPath, started.place, session, token, needs, started.placeless === true)

  const { place, key, kehikko, answer, hostDoor } = await mainContext(projectPath, started.projectId, token, needs, currentPlace(projectPath, session, started), placeKey)
  /* The guards of the modules placed there (protocol 2.61.0), for the tool hook: asked anyway, kept fresh before every model call. */
  if (answer) needs.keepGuards?.(token, answer.guards ?? [])

  /* The words are the protocol's, the same for every agent module; this module only delivers them. */
  const file = needs.toldFile(token)
  const told = readTold(file)
  /* The skills the session has: those its folder gave it and the CLI calls (skills.ts). A skill of the
     person's own by the same name runs instead, so that one is not held. Unknown without a folder. */
  const kit = needs.kitOf?.(token) ?? null
  const given = kit ? kitSkills(kit) : null
  const holds = given?.length ? given.filter((one) => one.state === 'callable').map((one) => one.name) : null
  const notes = conversationNotes({
    projectPath, session, token, needs, SELF, place, key, kehikko, answer, hostDoor, readSettings,
    held: () => holds, event, told,
  })
  let text = notes.text
  if (text === null) return null
  /* Sub-space-driven work (Jalez/kehikko#579): a start names the space's sub-spaces by path and where work that belongs to one goes, the same line in every agent module (`kehikot-agent-kit/serve/sub-spaces`). */
  if (notes.kind === 'start' && place) {
    const subSpaces = subSpacesNote((await needs.spacesTree?.(projectPath).catch(() => null)) ?? null, spaceOf(place), hostDoor)
    if (subSpaces) text = `${text}\n${subSpaces}`
  }
  if (notes.kind === 'start') {
    /* And the skills it was given, each a `/name` it can call (skills.ts): at every start, since a
       compaction or a /clear leaves the model without the list it was told before — and a
       kehikko-bound skill goes on only where this list names it (`guarded`). How Antigravity is given
       skills, not what it is told about the modules: Claude Code lists a plugin's skills itself. */
    const catalog = given ? skillsText(given) : null
    if (catalog) text = `${text}\n\n${catalog}`
  }
  const at = Date.now()
  const said: Said = notes.kind === 'start' || !told?.said ? { start: { at, text }, changes: [] } : { start: told.said.start, changes: [...told.said.changes, { at, text }].slice(-SAID_CHANGES) }
  writeTold(file, { ...notes.told, said })
  return answerOf(text)
}

function currentPlace(projectPath: string, session: string, started: Started) {
  /* Where it belongs now: the record's say, else where it was started (it is filed there at its first prompt). */
  const read = readPlaces(projectPath)
  const places = read.ok ? read.value : null
  return filedPlace(places, session, started.place, homeOf, named)
}

/* ------------------------------------------------------------------------ *
 * Guards and subagents (protocol 2.61.0)
 * ------------------------------------------------------------------------ */

/** How long the guards kept for a session are used before the host is asked again. */
export const GUARDS_FRESH_MS = 30_000

/** The CLI's shell tool, and the tool a session starts subagents with (the hooks docs' tool list). */
export const SHELL_TOOL = 'run_command'
export const SUBAGENT_TOOL = 'invoke_subagent'

/**
 * What the PreToolUse hook prints (the CLI's hooks reference): a `decision` (required), the `reason`
 * "shown to the agent or to you", and `overwrite`, "replacement arguments merged (shallow top-level
 * merge) into `toolCall.args` before execution" — the CLI then prepends a notice naming the changed
 * keys to the tool's result. `allow` "lets the call proceed, deferring to the next hook or default
 * policy": the person's permission rules judge the command that will run, as they would any other.
 */
export interface ToolAnswer {
  decision: 'allow' | 'deny'
  reason?: string
  overwrite?: Record<string, unknown>
}

/** The tool call in a PreToolUse hook's input (`toolCall: { name, args }`), or null. */
function toolCallOf(input: unknown): { name: string; args: Record<string, unknown> } | null {
  const call = input && typeof input === 'object' ? (input as { toolCall?: unknown }).toolCall : null
  if (!call || typeof call !== 'object') return null
  const { name, args } = call as { name?: unknown; args?: unknown }
  if (typeof name !== 'string' || !args || typeof args !== 'object' || Array.isArray(args)) return null
  return { name, args: args as Record<string, unknown> }
}

/** This CLI's name in the protocol's table of agent CLIs' tools. */
export const CLI = 'antigravity'

/** What the answer reads of this computer: the home folder for `~/` patterns, and which kind of git checkout a file is in (`checkoutOf`). */
export type { EditFiles } from 'kehikot-agent-kit/record/context-place'

export const EDIT_FILES: EditFiles = {
  home: homedir(), // kehikot-storage: allow read-only: the home folder an edit guard's ~/ patterns name
  checkoutOf: (path) => checkoutOf(path),
}

/** The folder a relative path in a tool call is read against: the session's first workspace path (the hook input's `workspacePaths`), or null. */
function workspaceOf(input: unknown): string | null {
  const paths = input && typeof input === 'object' ? (input as { workspacePaths?: unknown }).workspacePaths : null
  return Array.isArray(paths) && typeof paths[0] === 'string' ? paths[0] : null
}

/**
 * THE ANSWER to one tool call, from the hook's input and the session's guards: pure but for what
 * `files` reads. Every call goes through the protocol's one check (`checkToolCall`, protocol 2.80.0),
 * which applies every guard kind the placed modules declare to whichever of the CLI's tools it holds
 * (`CLI_TOOLS.antigravity`): a shell guard to `run_command` (its `CommandLine`), an edit guard to the
 * file `write_to_file`, `replace_file_content` or `multi_replace_file_content` edits (its
 * `TargetFile`; a relative one read against the first of the hook's `workspacePaths`).
 *
 * A rewrite overwrites only the command, with `allow`, and says what was done (`guardSays`) as the
 * reason. A deny refuses with the module's words. Null: run it as written — a tool no guard holds, no
 * guard, or `direct` (KEHIKOT_DIRECT in the session's environment). A rewritten command is handed off
 * (`handedOff`).
 */
export function guardAnswer(input: unknown, guards: readonly PlacedGuard[], direct = false, token: string | null = null, files: EditFiles = EDIT_FILES): ToolAnswer | null {
  const call = toolCallOf(input)
  if (!call) return null
  const decision = checkToolCall({ cli: CLI, tool: call.name, input: call.args, cwd: workspaceOf(input) }, guards, { home: files.home, checkoutOf: files.checkoutOf, env: direct ? { KEHIKOT_DIRECT: '1' } : {} })
  if (decision.action === 'pass') return null
  if (decision.action === 'deny') return { decision: 'deny', reason: guardSays(decision) }
  return { decision: 'allow', reason: `${guardSays(decision)} ${HANDED_OFF}`, overwrite: { [decision.field]: handedOff(decision.command, token) } }
}

/**
 * The command a guard rewrote, as it runs here. Antigravity's `run_command` waits for its command (past `WaitMsBeforeAsync` it goes on in the
 * background, but nothing documented tells the agent when it ends), and a guard's command may wait its turn for
 * many minutes — a work queue's guarded run waits in line. So it is asked to hand the work off and return
 * at once (`KEHIKOT_DETACH=1`), and the module that took it tells this session when it ends, by the
 * session's place token (`KEHIKOT_PLACE`, as a session hands its token to every door it calls). A
 * command that heeds neither runs as before.
 */
export function handedOff(command: string, token: string | null): string {
  return `KEHIKOT_DETACH=1 ${token && PLACE_TOKEN.test(token) ? `KEHIKOT_PLACE=${token} ` : ''}${command}`
}

/** What the agent is told beside a handed-off command. */
export const HANDED_OFF = "Queued work returns at once with its run's id; you'll be notified here when it finishes."

/** How a subagent's notes open (`subagentNotes`): a brief that already starts so is not told twice. */
const SUBAGENT_OPENS = 'Kehikot: you are a subagent'

/**
 * THE ANSWER to one `invoke_subagent` call: its `Subagents` (each spec's `Prompt`, `Role`,
 * `TypeName`, `Workspace`, the hooks docs' tool list) given back whole, each `Prompt` opened with
 * `notes`. Pure. A subagent "does not inherit the parent's existing conversation history" (the
 * subagents docs) and the CLI has no hook for a subagent's start, so its brief is the one place a
 * module's line reaches it. Null: start them as written — another tool, no notes, nothing to open.
 */
export function subagentAnswer(input: unknown, notes: string | null): ToolAnswer | null {
  const call = toolCallOf(input)
  if (!call || call.name !== SUBAGENT_TOOL || !notes || !Array.isArray(call.args.Subagents)) return null
  let changed = false
  const subagents = call.args.Subagents.map((one: unknown) => {
    if (!one || typeof one !== 'object' || Array.isArray(one)) return one
    const spec = one as Record<string, unknown>
    if (typeof spec.Prompt !== 'string' || spec.Prompt.startsWith(SUBAGENT_OPENS)) return one
    changed = true
    return { ...spec, Prompt: `${notes}\n\n---\n\n${spec.Prompt}` }
  })
  return changed ? { decision: 'allow', overwrite: { Subagents: subagents } } : null
}

/**
 * What `guard.sh` prints when Kehikot did not answer and the call runs unguarded: one line, kept beside
 * the session's token (`kehikot/unguarded`) and rewritten when the work queue the host names changes,
 * so its words are that queue's own. Without the file the script says only that the guards were not
 * asked.
 */
export function unguardedHook(queue: WorkQueue | null): string {
  return JSON.stringify({ decision: 'allow', reason: unguardedSaid(queue, 'this call') })
}

/** A command that may post was checked and runs as written. The session's hook lets such a command run on nothing less: not on an empty answer, not on none. */
export const CLEAR = { decision: 'allow' } as const

export interface GuardNeeds extends Pick<ContextNeeds, 'program' | 'startedOf' | 'host' | 'kitOf'>, Partial<Pick<ContextNeeds, 'toldFile'>>, GuardCache {
  /** Whether a command posts a text that names another project of the person's (the kit's `checkPosting`). */
  posting?(command: string, cwd: string | null, vars: PostingAsked['vars']): Promise<Posting>
}

/**
 * The session's tool hook (`guard.sh` → `POST /api/guard`), before a tool the protocol's table holds
 * (`CLI_TOOLS.antigravity`) or a subagent's start:
 *
 *  - a held tool (`run_command`, the file-editing tools): what becomes of the call under the guards of the modules placed on its
 *    kehikko. The guards kept from the last ask of the host are used while fresh (`GUARDS_FRESH_MS`),
 *    else the host is asked again, without messages.
 *  - `invoke_subagent`: each subagent's brief opened with `subagentNotes` — the place, what the
 *    modules there say to agents, their guards and the kehikko's skills. Asked of the host WITHOUT
 *    messages: those are the session's, and a subagent's notes never count them delivered.
 *
 * Any doubt — no place, a token this module did not give out — is null: the call runs as written.
 * A shell command of a session with a place whose host does not answer and whose guards were never
 * kept is `UNKNOWN`: Kehikot is restarting, and guard.sh asks again.
 *
 * First, and whatever the guards and `direct` say: a command that posts (`gh`, `git push`) is held to the kit's
 * `checkPosting`. Refused when its text names another project of the person's or cannot be read; unknown while the
 * host does not answer.
 */
export async function guard(asked: { session: string; token: string | null; input: unknown; direct?: boolean; posting?: PostingAsked }, needs: GuardNeeds): Promise<ToolAnswer | typeof CLEAR | null | typeof UNKNOWN> {
  const { session, token } = asked
  if (!needs.program.isId(session) || !token || !PLACE_TOKEN.test(token)) return null
  const tool = toolCallOf(asked.input)?.name
  if (tool === SUBAGENT_TOOL) return subagentBrief(session, token, asked.input, needs)
  if (!toolReading(CLI, tool)) return null
  const reading = toolReading(CLI, tool)
  const args = toolCallOf(asked.input)?.args ?? {}
  const command = reading?.kind === 'shell' ? args[reading.command] : undefined
  if (typeof command === 'string') {
    const posting = await (needs.posting ?? ((text, folder, vars) => checkPosting(text, folder, postingPort(vars))))(command, folderOf(args, workspaceOf(asked.input)), asked.posting?.vars)
    if (posting.action === 'refuse') return { decision: 'deny', reason: posting.why }
    if (posting.action === 'unknown') return UNKNOWN
  }
  const guards = await sessionGuards(token, needs, GUARDS_FRESH_MS, () => resolvePlace(session, token, needs, projectRoot, currentPlace))
  if (!guards) return UNKNOWN
  return guardAnswer(asked.input, guards, Boolean(asked.direct), token) ?? (asked.posting?.sure && typeof command === 'string' ? CLEAR : null)
}

/** What `guard` answers when the session's guards cannot be known now: `/api/guard` says 503, and the hook asks again while Kehikot restarts. */
export const UNKNOWN = 'unknown' as const

async function subagentBrief(session: string, token: string, input: unknown, needs: GuardNeeds): Promise<ToolAnswer | null> {
  const where = resolvePlace(session, token, needs, projectRoot, currentPlace)
  if (!where) return null
  const { projectPath, started, place, kehikko } = where
  const answer = await needs.host({ projectPath, projectId: started.projectId, token, kehikko, messages: false, notices: true }).catch(() => null)
  if (answer) needs.keepGuards(token, answer.guards ?? [])
  const unread = Boolean(place.kehikko && !kehikko)
  const kit = needs.kitOf?.(token) ?? null
  const given = kit ? kitSkills(kit) : null
  const holds = given?.length ? given.filter((one) => one.state === 'callable').map((one) => one.name) : null
  const notes = subagentNotes(
    {
      place: notesPlace(projectPath, place),
      modules: unread ? null : (answer?.modules ?? null),
      absent: answer?.absent ?? null,
      hostDoor: answer?.doors.find((door) => door.module === 'kehikko')?.name ?? null,
      self: SELF,
      holds,
      kehikkoSkills: unread ? null : (answer?.kehikkoSkills ?? null),
      /* Kehikot's own changes for agents (protocol 2.62.0), told to a subagent as to its session. */
      host: answer?.host ?? null,
      /* The project's notice board (protocol 2.114.0): a subagent edits files too. Nothing is kept as told. */
      board: answer?.notices ?? null,
    },
    answer?.guards ?? null,
    /* What the session was last told: what changed since then is said to the subagent too (protocol 2.62.0). Nothing is written. */
    needs.toldFile ? readTold(needs.toldFile(token)) : null,
  )
  return subagentAnswer(input, notes)
}
