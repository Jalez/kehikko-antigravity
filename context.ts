import { checkPosting, type Posting, type PostingAsked } from 'kehikot-agent-kit/serve/posting'
import { spaceOf } from 'kehikot-agent-kit/page/place'
import { subSpacesNote } from 'kehikot-agent-kit/serve/sub-spaces'
import type { SpaceNode } from 'kehikot-module-protocol'
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname } from 'node:path'

import { checkToolCall, checkoutOf } from 'kehikot-module-protocol/serve'
import { NOTICE_LIMITS, type BoardTold, doorCarriesPlace, guardSays, toolReading, researchLine, sessionNotes, subagentNotes, type NotesPlace, type NotesTold, type PlacedGuard, type WorkQueue } from 'kehikot-module-protocol'

import type { DoorsAsked, HostPlace } from './doorConfig.ts'
import { ID } from './manifest.ts'
import { placeKey } from './place.ts'
import { folderOf, postingPort } from './posting.ts'
import type { Program } from './program.ts'
import { kitSkills, skillsText } from './skills.ts'
import { PLACE_TOKEN, born, byToken, homeOf, isPlaceless, placeAt, projectRoot, readPlaces, readSettings, type NamedPlace, type Places } from './record.ts'
import { unguardedSaid } from './workQueue.ts'

/**
 * What a session this module started is told of where it is, without anybody typing anything:
 * its place, and the modules on its kehikko. And the session filed under that place, as
 * `/kehikot-here` would file it.
 *
 * ## How it is told
 *
 * A session started here is given two hooks in its own folder — `SessionStart` and
 * `PreInvocation` (`.agents/hooks.json`, see `hooksJson` in program.ts and `sessionKit` in
 * skills.ts) — that run `context.sh`, which posts the conversation's id and its place token to
 * `POST /api/context` and prints what comes back. The CLI adds what such a hook prints as
 * `injectSteps` to the conversation; a `systemMessage` step "persists in the conversation trajectory
 * across turns" (the CLI's own hooks reference, built into `agy` 1.4.12 and on
 * antigravity.google/docs/hooks). `SessionStart` runs once, when a new conversation starts, before
 * its first model call; `PreInvocation` before every model call. Sessions started outside Kehikot do
 * not have these hooks, so none of this reaches them: assigning one is a person's say
 * (`/kehikot-here`). Not measured with an account: the stand-in CLI (test/stand-in/agy) runs the
 * hooks as documented.
 *
 *  - **At a start** — a new conversation (`SessionStart`), or the first model call of a process
 *    that has told this conversation nothing yet (a resumed one: what it was told is kept beside its
 *    folder, which a new process does not have) — the whole of it: the place, one line per module on
 *    the kehikko, with its MCP server's name in this session and its skills, and the skills given to
 *    it, as `/name` entries (`skillsText`).
 *  - **Before a model call**, only what changed since the session was last told: modules put on the
 *    kehikko or taken off it, or the conversation moved to another place by the person. Nothing
 *    when nothing changed (the CLI is then told nothing: `{}`), which is every call but the rare
 *    one. What it was told is kept beside its doors (`toldFile`).
 *
 * The modules are the host's to say (`modules` in its answer to `POST /host/place`, asked again
 * with the session's own token each time). A host too old to list them, or one that does not
 * answer, gets the place said and the modules left to `read_canvas`. What a module calls itself
 * and its one line are its own words: quoted, one line each, and said to be text.
 *
 * ## The filing
 *
 * A conversation this module started is filed under the place it was started at as soon as it is
 * a conversation — Antigravity holds a record of it — exactly as `/kehikot-here` files one: it
 * belongs there, and is that kehikko's own when the kehikko had none (`born`). `settle` in
 * live.ts does this while this process holds the run; the hook does it whatever happened to the
 * run in between (this module restarted, the view closed, the conversation cleared into a new
 * one). Never for a conversation the record already files somewhere — it stays where the person
 * put it — nor one a person took off its place (`detached`) or said is not a Kehikot one
 * (`ignored`).
 */

/** Where a token's conversation was started, as this module gave it out. */
export interface Started {
  projectPath: string
  projectId: string | null
  place: NamedPlace
  /** A task started with no place (Jalez/kehikko#827): filed as listed there, with no home and not as its own. */
  placeless?: true
}

export interface ContextNeeds {
  program: Pick<Program, 'isId' | 'settled'>
  /** Where the conversation behind a token was started: from the runs, what was issued, or its kept folder. Null for a token this module did not give out. */
  startedOf(token: string): Started | null
  /** The host's answer for this token now (`hostPlace`): its doors and the modules on its kehikko. */
  host(asked: DoorsAsked): Promise<HostPlace | null>
  /** The names of the doors the conversation was started with, when known. */
  doorsOf(token: string): string[] | null
  /** Where what the conversation was last told is kept. */
  toldFile(token: string): string
  /** The record changed under this project: what `/kehikot-here` calls after it files one. */
  told(projectPath: string, assigned?: { key: string; session: string }): void
  log(line: string): void
  /**
   * The project's tree of spaces (`spaces.tree`, `spaces:read`), for the line a start is told about sub-space-driven
   * work (`kehikot-agent-kit/serve/sub-spaces`): the space's sub-spaces by path. Absent or null: no line.
   */
  spacesTree?(projectPath: string): Promise<readonly SpaceNode[] | null>
  /** The session's own folder, which holds the skills it was given (skills.ts), while it runs. */
  kitOf?(token: string): string | null
  /** Run something a moment later: the filing is tried again while Antigravity writes its record. Absent: not again. */
  later?(run: () => void, ms: number): void
  /** Keep the guards the host handed for a token's session (protocol 2.61.0), for its tool hook (`guard`). Absent: not kept. */
  keepGuards?(token: string, guards: PlacedGuard[]): void
}

export type ContextEvent = 'SessionStart' | 'PreInvocation'
const EVENTS: readonly ContextEvent[] = ['SessionStart', 'PreInvocation']

/** What a hook prints for the CLI to add to the conversation: one system message, kept across turns. */
export interface HookAnswer {
  injectSteps: [{ systemMessage: { systemMessage: string } }]
}

/** The answer that carries `text`. */
export const answerOf = (text: string): HookAnswer => ({ injectSteps: [{ systemMessage: { systemMessage: text } }] })

/**
 * What a conversation was last told (the protocol's `NotesTold`: its place by key, the modules on it
 * and the installed ones absent from it), and the words themselves: the last full notes and what
 * was added at prompts since, which the page shows the person ("What this conversation was told").
 */
export interface Told extends NotesTold {
  said?: Said
}

/** The words a conversation was told: the last full notes, and each change told at a prompt after them. */
export interface Said {
  start: { at: number; text: string }
  changes: { at: number; text: string }[]
}

/** How many changes after the last full notes are kept to show. */
const SAID_CHANGES = 20

/** How often, and how far apart, a filing waits for Antigravity's record of a prompt just sent. */
const FILE_TRIES = 10
const FILE_EVERY = 500

/**
 * This module, as the notes name it: it is not listed among the modules around its own session, and
 * its door is where "Research complete" is said. The words themselves are the protocol's
 * (`sessionNotes`), the same for every module that runs agent sessions.
 */
export const SELF = { module: ID, name: 'Antigravity', door: 'kehikko-antigravity' } as const

/**
 * What a session is told about "Research complete" (research.ts): how it says that a finished turn,
 * or a subagent's, was research. An explorer subagent, or one whose task reads as research, is
 * noticed anyway.
 */
export const RESEARCH_LINE = researchLine(SELF)

export function readTold(file: string): Told | null {
  try {
    const said = JSON.parse(readFileSync(file, 'utf8')) as { key?: unknown; version?: unknown; modules?: unknown; absent?: unknown; names?: unknown; said?: unknown; kehikkoSkills?: unknown; lines?: unknown; act?: unknown; versions?: unknown; host?: unknown; board?: unknown }
    const ids = (list: unknown): string[] | null => (Array.isArray(list) ? list.filter((one): one is string => typeof one === 'string') : null)
    const names = said.names && typeof said.names === 'object' && !Array.isArray(said.names) ? Object.fromEntries(Object.entries(said.names).filter((pair): pair is [string, string] => typeof pair[1] === 'string')) : undefined
    return {
      key: typeof said.key === 'string' ? said.key : null,
      /* A record kept before the notes had a version has none: the protocol reads that as the old wording, so the full new notes are said once. */
      ...(typeof said.version === 'number' && Number.isFinite(said.version) ? { version: said.version } : {}),
      modules: ids(said.modules),
      ...(said.absent !== undefined ? { absent: ids(said.absent) } : {}),
      ...(names ? { names } : {}),
      ...(marks(said.kehikkoSkills) ? { kehikkoSkills: marks(said.kehikkoSkills)! } : {}),
      /* What each module said to agents, and the versions told (protocol 2.50.0, 2.62.0): kept, or a reworded line or an update is never told. */
      ...(marks(said.lines) ? { lines: marks(said.lines)! } : {}),
      ...(typeof said.act === 'boolean' ? { act: said.act } : {}),
      ...(marks(said.versions) ? { versions: marks(said.versions)! } : {}),
      ...(typeof said.host === 'string' ? { host: said.host } : {}),
      /* What it was told of the notice board (protocol 2.114.0): kept, or the whole board is said again at every prompt. */
      ...(boardToldOf(said.board) ? { board: boardToldOf(said.board)! } : {}),
      ...(saidOf(said.said) ? { said: saidOf(said.said)! } : {}),
    }
  } catch {
    return null
  }
}

/** The kehikko's skills a conversation was told of, by name with each text's mark (protocol 2.53.0); null when none were kept. */
function marks(raw: unknown): Record<string, string> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  return Object.fromEntries(Object.entries(raw).filter((pair): pair is [string, string] => typeof pair[1] === 'string').slice(0, 64))
}

/** What a conversation was told of the notice board (the protocol's `BoardTold`): each notice's `rev` by id, the overlaps, the notices it was warned of. Null when none was kept. */
export function boardToldOf(raw: unknown): BoardTold | null {
  const it = raw as { notices?: unknown; overlaps?: unknown; warned?: unknown } | null
  if (!it || typeof it !== 'object' || !it.notices || typeof it.notices !== 'object' || Array.isArray(it.notices)) return null
  return {
    notices: Object.fromEntries(Object.entries(it.notices).filter((pair): pair is [string, number] => Number.isInteger(pair[1]))),
    overlaps: Array.isArray(it.overlaps) ? it.overlaps.filter((one): one is string => typeof one === 'string') : [],
    warned: Array.isArray(it.warned) ? it.warned.filter((one): one is number => Number.isInteger(one) && one >= 1).slice(-NOTICE_LIMITS.WARNED) : [],
  }
}

const text = (one: unknown): { at: number; text: string } | null => {
  const it = one as { at?: unknown; text?: unknown } | null
  return it && typeof it.at === 'number' && typeof it.text === 'string' ? { at: it.at, text: it.text } : null
}

function saidOf(raw: unknown): Said | null {
  const it = raw as { start?: unknown; changes?: unknown } | null
  const start = it ? text(it.start) : null
  if (!start) return null
  return { start, changes: Array.isArray(it!.changes) ? it!.changes.flatMap((one) => text(one) ?? []).slice(-SAID_CHANGES) : [] }
}

/** What the conversation behind a token was last told, in words, to show the person; null when nothing is kept. */
export function toldWords(file: string): Said | null {
  return readTold(file)?.said ?? null
}

function writeTold(file: string, told: Told): void {
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    chmodSync(dirname(file), 0o700)
    const temporary = `${file}.${process.pid}.tmp`
    writeFileSync(temporary, JSON.stringify(told), { mode: 0o600 })
    renameSync(temporary, file)
  } catch {
    /* Not kept: the next prompt says it again, which is the most that costs. */
  }
}

/** A place filed under a key, with the names the record and the place it was started at know it by. */
function named(key: string, places: Places, started: NamedPlace): NamedPlace | null {
  const read = placeAt(places, key)
  /* The kehikko it was started on, when the record has none beside the space's key yet. */
  const place = read && read.kehikko === null && placeKey(started) === key ? { ...read, kehikko: started.kehikko } : read
  if (!place) return null
  const entry = Object.hasOwn(places.places, key) ? places.places[key] : undefined
  const same = placeKey(started) === key
  return {
    ...place,
    ...(entry?.kehikko?.name || (same && started.kehikkoName) ? { kehikkoName: entry?.kehikko?.name || started.kehikkoName } : {}),
    ...(same && started.partNames ? { partNames: started.partNames } : {}),
  }
}

/**
 * File a conversation this module started under the place it was started at, when the record
 * files it nowhere and nobody said otherwise (see "The filing"). True when nothing is left to file:
 * filed now, or a sub-agent's thread whose conversation is filed already.
 */
export async function autoFile(projectPath: string, place: NamedPlace, said: string, token: string, needs: ContextNeeds, placeless = false): Promise<boolean> {
  const read = readPlaces(projectPath)
  if (!read.ok || leftAlone(read.value, said)) return false
  /* What it settles as: a sub-agent's thread (a hook run inside it) is the conversation that spawned it. */
  const session = await needs.program.settled(projectPath, said, 0)
  if (!session) return false
  /* A sub-agent's thread whose conversation is filed already, or kept out: nothing is left to file, nor to wait for. */
  if (session !== said && leftAlone(read.value, session)) return true
  /* One token, one conversation: a conversation cleared into a new one in the same process is filed without it. */
  const free = !byToken(read.value, token)
  const before = ownOfKey(read.value, placeKey(place))
  const written = born(projectPath, place, session, free ? token : null, placeless ? { placeless: true } : {})
  if (!written.ok) {
    needs.log(`antigravity: ${session} could not be filed under the place it was started at — ${written.error}`)
    return false
  }
  needs.log(`antigravity: ${session} filed under the place it was started at${before ? '' : ', as its kehikko’s own (it had none)'} — no /kehikot-here needed`)
  needs.told(projectPath, { key: placeKey(place), session })
  return true
}

/** A place as the notes say it: the folder, the space (or, from an older host, the epic and parts by id and name), the kehikko by key and name. */
function notesPlace(projectPath: string, place: NamedPlace): NotesPlace {
  const kehikko = place.kehikko ? ('key' in place.kehikko ? place.kehikko.key : String(place.kehikko.id)) : null
  return {
    project: projectPath,
    epic: place.epic,
    parts: place.parts.map((id, i) => ({ id, ...(place.partNames?.[i] ? { name: place.partNames[i] } : {}) })),
    kehikko: kehikko ? { key: kehikko, ...(place.kehikkoName ? { name: place.kehikkoName } : {}) } : null,
    ...(place.space?.length ? { space: place.space.map((step) => ({ ...step })) } : {}),
  }
}

/** Filed already, or kept out of filing by a person: never filed by itself. */
function leftAlone(places: Places, id: string): boolean {
  const entry = Object.hasOwn(places.sessions, id) ? places.sessions[id] : undefined
  return Boolean(homeOf(places, id) || entry?.ignored || entry?.detached || isPlaceless(places, id))
}

const ownOfKey = (places: Places, key: string): string | null => (Object.hasOwn(places.places, key) ? (places.places[key]?.own ?? places.places[key]?.current ?? null) : null)

/** File it now, or a moment later while Antigravity writes its record of the prompt just sent. */
async function fileSoon(projectPath: string, place: NamedPlace, session: string, token: string, needs: ContextNeeds, left = FILE_TRIES, placeless = false): Promise<void> {
  if (await autoFile(projectPath, place, session, token, needs, placeless)) return
  const read = readPlaces(projectPath)
  const entry = read.ok && Object.hasOwn(read.value.sessions, session) ? read.value.sessions[session] : undefined
  if (left <= 1 || !needs.later || (read.ok && homeOf(read.value, session)) || entry?.ignored || entry?.detached) return
  needs.later(() => void fileSoon(projectPath, place, session, token, needs, left - 1, placeless).catch(() => {}), FILE_EVERY)
}

/**
 * Answer one hook: file the conversation where it was started if it belongs nowhere yet, and say
 * what it is to be told — everything at a start, what changed at a prompt, or nothing (null).
 */
export async function context(asked: { event: string; session: string; token: string | null }, needs: ContextNeeds): Promise<HookAnswer | null> {
  const event = EVENTS.find((one) => one === asked.event)
  const { session, token } = asked
  if (!event || !needs.program.isId(session) || !token || !PLACE_TOKEN.test(token)) return null
  const started = needs.startedOf(token)
  if (!started) return null
  const root = projectRoot(started.projectPath)
  if (!root.ok) return null
  const projectPath = root.value

  /* A prompt was sent: the conversation exists, or is about to. A start of one the record holds already (resumed, woken) is filed at once. */
  if (event === 'PreInvocation') await fileSoon(projectPath, started.place, session, token, needs, FILE_TRIES, started.placeless === true)
  else await autoFile(projectPath, started.place, session, token, needs, started.placeless === true)

  /* Where it belongs now: the record's say, else where it was started (it is filed there at its first prompt). */
  const read = readPlaces(projectPath)
  const places = read.ok ? read.value : null
  const home = places ? homeOf(places, session) : null
  const entry = places && Object.hasOwn(places.sessions, session) ? places.sessions[session] : undefined
  const place = home && places ? named(home, places, started.place) : entry?.detached || entry?.ignored ? null : started.place
  const key = place ? placeKey(place) : null

  const kehikko = place?.kehikko && 'key' in place.kehikko ? place.kehikko.key : null
  const answer = place ? await needs.host({ projectPath, projectId: started.projectId, token, kehikko, messages: true, notices: true }).catch(() => null) : null
  const hostDoor = answer?.doors.find((door) => door.module === 'kehikko')?.name ?? null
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
  const notes = sessionNotes(
    {
      place: place ? notesPlace(projectPath, place) : null,
      /* A kehikko this record names only by its old row number was not asked about: its modules are read_canvas's to say. */
      modules: place?.kehikko && !kehikko ? null : (answer?.modules ?? null),
      absent: answer?.absent ?? null,
      hostDoor,
      self: SELF,
      connected: needs.doorsOf(token),
      key,
      /* Unread messages from other agent sessions, handed by the host and now delivered (protocol 2.41.0). */
      messages: answer?.messages ?? null,
      messagesMore: answer?.messagesMore ?? 0,
      /* Only a door that carries the token lists the message tools; one without is told so, and how to get them (protocol 2.66.0, Jalez/kehikko-claude#80). */
      messaging: answer?.messages ? { session, listed: doorCarriesPlace(needs.doorsOf(token), SELF) } : null,
      /* The person's standing permission to act on messages (protocol 2.43.0), this project's setting. */
      actOnMessages: readSettings(projectPath).actOnMessages,
      holds,
      /* The skills the person wrote for this kehikko (protocol 2.53.0): written into the session's folder at
         its start; one added since is said with the host's tool to read it. */
      kehikkoSkills: place?.kehikko && !kehikko ? null : (answer?.kehikkoSkills ?? null),
      /* Kehikot's own changes for agents (protocol 2.62.0); each module's are on it in `modules`. Said once after an update. */
      host: answer?.host ?? null,
      /* The project's notice board (protocol 2.114.0): what other sessions and the person say is true there now, quoted, to read. Whole at a start, then each change once. */
      board: answer?.notices ?? null,
    },
    event === 'SessionStart' ? 'start' : 'prompt',
    told,
  )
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

/* ------------------------------------------------------------------------ *
 * Guards and subagents (protocol 2.61.0)
 * ------------------------------------------------------------------------ */

/** Where the conversation behind a token belongs now, as `context` reads it, without filing anything. Null when it belongs nowhere. */
function whereNow(session: string, token: string, needs: Pick<ContextNeeds, 'startedOf'>): { projectPath: string; started: Started; place: NamedPlace; kehikko: string | null } | null {
  const started = needs.startedOf(token)
  if (!started) return null
  const root = projectRoot(started.projectPath)
  if (!root.ok) return null
  const projectPath = root.value
  const read = readPlaces(projectPath)
  const places = read.ok ? read.value : null
  const home = places ? homeOf(places, session) : null
  const entry = places && Object.hasOwn(places.sessions, session) ? places.sessions[session] : undefined
  const place = home && places ? named(home, places, started.place) : entry?.detached || entry?.ignored ? null : started.place
  if (!place) return null
  const kehikko = place.kehikko && 'key' in place.kehikko ? place.kehikko.key : null
  return { projectPath, started, place, kehikko }
}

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
export interface EditFiles {
  home: string | null
  checkoutOf(path: string): 'main' | 'linked' | null
}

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

export interface GuardNeeds extends Pick<ContextNeeds, 'program' | 'startedOf' | 'host' | 'kitOf'>, Partial<Pick<ContextNeeds, 'toldFile'>> {
  /** The guards kept for a token's session, and when; null when none are kept. */
  keptGuards(token: string): { at: number; guards: PlacedGuard[] } | null
  keepGuards(token: string, guards: PlacedGuard[]): void
  now?(): number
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
  const now = needs.now?.() ?? Date.now()
  const kept = needs.keptGuards(token)
  let guards = kept && now - kept.at < GUARDS_FRESH_MS ? kept.guards : null
  if (guards === null) {
    const where = whereNow(session, token, needs)
    const answer = where ? await needs.host({ projectPath: where.projectPath, projectId: where.started.projectId, token, kehikko: where.kehikko, messages: false }).catch(() => null) : null
    /* The session has a place, the host did not answer (Kehikot restarting) and nothing was kept: not known, so not "no guards". guard.sh asks again. */
    if (where && !answer && !kept) return UNKNOWN
    guards = answer ? (answer.guards ?? []) : (kept?.guards ?? [])
    needs.keepGuards(token, guards)
  }
  return guardAnswer(asked.input, guards, Boolean(asked.direct), token) ?? (asked.posting?.sure && typeof command === 'string' ? CLEAR : null)
}

/** What `guard` answers when the session's guards cannot be known now: `/api/guard` says 503, and the hook asks again while Kehikot restarts. */
export const UNKNOWN = 'unknown' as const

async function subagentBrief(session: string, token: string, input: unknown, needs: GuardNeeds): Promise<ToolAnswer | null> {
  const where = whereNow(session, token, needs)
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
