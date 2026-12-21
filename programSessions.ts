import { settledTop, type Lineage } from 'kehikot-agent-kit/serve/top'
import { existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { readPlaces } from './record.ts'
import { agyHome } from './programDiscovery.ts'
import { type Recorded } from './programTypes.ts'

/* ------------------------------------------------------------------------ *
 * Its records: ~/.gemini/antigravity-cli/brain/<conversation id>/
 * ------------------------------------------------------------------------ */

/** A conversation id as the CLI spells one: a UUID (the hooks docs' `conversationId`). */
export const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** Where a conversation's folder is: `brain/<id>/` under the CLI's app data dir. */
export function brainDir(id: string, env: NodeJS.ProcessEnv = process.env): string {
  return join(agyHome(env), 'brain', id)
}

/** Where the CLI writes a conversation's transcript (the hooks docs' `transcriptPath`). */
export function transcriptOf(id: string, env: NodeJS.ProcessEnv = process.env): string {
  return join(brainDir(id, env), '.system_generated', 'logs', 'transcript.jsonl')
}

/**
 * The transcript of conversation `id`, or null when this computer has none. Only its size and time
 * are read: its format is not documented, so nothing in it is parsed.
 */
export async function recordFile(_projectPath: string, id: string, env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  if (!SESSION_ID.test(id)) return null
  try {
    return (await stat(transcriptOf(id, env))).isFile() ? transcriptOf(id, env) : null
  } catch {
    return null
  }
}

export const LABEL_CHARS = 80

const line = (text: unknown, most: number): string => {
  const first = typeof text === 'string' ? (text.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').split('\n').map((one) => one.trim()).find(Boolean) ?? '') : ''
  return first.length > most ? `${first.slice(0, most - 1).trimEnd()}…` : first
}

/**
 * The titles the CLI gave conversations, by id, as their status lines said them
 * (`conversation_title`, see status.sh). The CLI's own records are not read for a label: their
 * format is not documented. Kept for this process; the record keeps the label it was given.
 */
const TITLES = new Map<string, string>()

/** Keep a conversation's title; true when it is new. */
export function learnTitle(id: string, title: string): boolean {
  if (!SESSION_ID.test(id)) return false
  const said = line(title, LABEL_CHARS)
  if (!said || TITLES.get(id) === said) return false
  TITLES.delete(id)
  TITLES.set(id, said)
  while (TITLES.size > 2048) TITLES.delete(TITLES.keys().next().value!)
  return true
}

export const titleOf = (id: string): string => TITLES.get(id) ?? ''

/**
 * Conversations a session of this module's own reported (its hooks or status line, during a turn):
 * they exist, whether or not the CLI keeps them where `brainDir` looks.
 */
const VOUCHED = new Set<string>()

/**
 * Whether this computer has conversation `id`: its folder, or a report of a session of this
 * module's. Only where the CLI keeps no `brain/` folder at all — its records elsewhere than the docs
 * say — is the project's record taken for it, so that a conversation is not lost to a layout this
 * module did not foresee; where it does keep one, a conversation without a folder there is missing.
 */
function exists(projectPath: string, id: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!SESSION_ID.test(id)) return false
  if (VOUCHED.has(id) || existsSync(brainDir(id, env))) return true
  if (!projectPath || existsSync(join(agyHome(env), 'brain'))) return false
  const read = readPlaces(projectPath)
  return read.ok && Object.hasOwn(read.value.sessions, id)
}

async function lastActiveOf(id: string, fallback: number, env: NodeJS.ProcessEnv = process.env): Promise<number> {
  for (const file of [transcriptOf(id, env), brainDir(id, env)]) {
    try {
      return (await stat(file)).mtimeMs
    } catch {
      /* Next. */
    }
  }
  return fallback
}

/**
 * The conversations of a project, as far as this module can tell: the ones its record holds and the
 * ones asked for, that this computer has. The CLI's own list (`/resume`) is not readable from here —
 * its records are not documented — so a conversation started outside Kehikot is listed only once
 * `/kehikot-here` filed it.
 */
export async function sessions(projectPath: string, also: readonly string[] = []): Promise<Recorded[]> {
  const read = projectPath ? readPlaces(projectPath) : null
  const recorded = read?.ok ? read.value.sessions : {}
  const ids = new Set([...also.filter((id) => SESSION_ID.test(id)), ...Object.keys(recorded).filter((id) => SESSION_ID.test(id))])
  const found: Recorded[] = []
  for (const id of ids) {
    if (!exists(projectPath, id)) continue
    const entry = Object.hasOwn(recorded, id) ? recorded[id] : undefined
    const label = titleOf(id) || entry?.label || ''
    const kept = entry?.lastActive ? Date.parse(entry.lastActive) : NaN
    const lastActive = await lastActiveOf(id, Number.isFinite(kept) ? kept : 0)
    found.push({ id, label, firstPrompt: label, lastPrompt: '', prs: [], next: [], lastActive })
  }
  return found.sort((a, b) => b.lastActive - a.lastActive)
}

/** Where a conversation is now, from an id it was once under. The CLI keeps one id per conversation, so it is that id. */
export function headOf(id: string, _held?: ReadonlyMap<string, Recorded>, _live?: ReadonlySet<string>): string {
  return id
}

/* ------------------------------------------------------------------------ *
 * A new session's id, which the CLI chooses
 * ------------------------------------------------------------------------ */

/**
 * The id the CLI gave each new session this module started, by the id this module opened it under.
 *
 * The CLI takes no conversation id on its command line for a new conversation. Its hooks name it —
 * every hook is handed `conversationId` — and so does its status line (`conversation_id`); `tell.sh`
 * and `status.sh` pass it here beside the run's own id, which only this module and the session's
 * environment know. A conversation switched to in the same process (`/resume`, a new one) is said
 * the same way.
 */
const LEARNED = new Map<string, string>()

export function learnSession(opened: string, session: string): void {
  if (!SESSION_ID.test(opened) || !SESSION_ID.test(session)) return
  LEARNED.delete(opened)
  LEARNED.set(opened, session)
  VOUCHED.add(session)
  while (LEARNED.size > 1024) LEARNED.delete(LEARNED.keys().next().value!)
}

/** The conversation a run's own id was said to be (`learnSession`), or null. */
export const learnedSession = (opened: string): string | null => LEARNED.get(opened) ?? null

/** A session of this module's said it is on `session`, during a turn: it exists. */
export function vouch(session: string): void {
  if (SESSION_ID.test(session)) VOUCHED.add(session)
}

/** A recorded conversation's parent: none. Antigravity's records name no parent (its subagents are child records of the session's own), so a recorded id is its own conversation. */
const LINEAGE = async (_projectPath: string, _id: string): Promise<Lineage | null> => null

/**
 * Whose a recorded conversation is, for the kit's sub-agent rule: `undefined` when there is no record of it,
 * `null` for a top-level conversation, its parent for a sub-agent's (`LINEAGE`).
 */
export async function lineageOf(projectPath: string, id: string): Promise<Lineage | null | undefined> {
  const one = id
  if (!(exists(projectPath, one))) return undefined
  return LINEAGE(projectPath, one)
}

/** The conversation `id` is, once there is a record of it: its top-level conversation (the kit's rule), never a sub-agent's. */
export async function settled(projectPath: string, id: string): Promise<string | null> {
  return settledTop(LEARNED.get(id) ?? id, (one) => lineageOf(projectPath, one))
}

/** What `/kehikot-here` takes as a recorded conversation's folder: none is readable from the CLI's records. */
export async function folderOfRecord(_id: string): Promise<string | null> {
  return null
}

/** Whether this computer has a record of conversation `id` at all (its folder under `brain/`). */
export function hasRecord(id: string, env: NodeJS.ProcessEnv = process.env): boolean {
  return SESSION_ID.test(id) && (VOUCHED.has(id) || existsSync(brainDir(id, env)))
}
