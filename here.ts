import { basename } from 'node:path'

import { placeTokenLine } from 'kehikot-module-protocol'
import { issuePlaceToken } from 'kehikot-module-protocol/serve'

import { freshToken } from './doorConfig.ts'
import { placeOf, projectIdAt, rememberPlaced, type Showing } from './live.ts'
import { ID } from './manifest.ts'
import { isKehikkoKey, placeKey } from './place.ts'
import { placeSpace } from './spaces.ts'
import { hasRecord, type Program } from './program.ts'
import { assign, disconnect, homeOf, isDetached, ownOf, projectRoot, readPlaces, tokenFor, type NamedPlace, type Places } from './record.ts'

/**
 * `/kehikot-here`: a person types it in an Antigravity conversation, and that conversation is
 * assigned to the kehikko they have on screen.
 *
 * A conversation started from an Antigravity container does not need it: it is filed under the place it
 * was started at by itself, the same way (`autoFile` in context.ts). `/kehikot-here` is for one
 * started anywhere else, and for moving one.
 *
 * ## Why a skill can, where the MCP door cannot
 *
 * The CLI tells an MCP server the calling conversation only as `_meta` on a tool call
 * (`antigravity.google/root_conversation_id`), which this module's door does not trust from a
 * caller. A command it runs is different: the CLI exports `ANTIGRAVITY_CONVERSATION_ID` to what it
 * runs (found in the CLI; not measured with an account). The skill (`plugin/skills/kehikot-here/
 * SKILL.md`) has the model run one `curl` to `POST /api/here?session=$ANTIGRAVITY_CONVERSATION_ID&
 * folder=$PWD&say=<words>` on this module's port, and repeat the answer.
 *
 * ## What the door believes, and what it does not
 *
 * Anything on this machine can reach the door without a ticket, so the id and the folder are
 * claims. The folder is an agy process's own when one started on that conversation by id is
 * running; otherwise the claimed folder is taken only for a conversation this computer has a
 * record of (`brain/<id>/`). Either way it must be a project the host holds. An id nothing has
 * seen is refused.
 *
 * The target is never guessed: the place a framed page of this module has on screen in that
 * project, with an Antigravity container on the open kehikko (`Runs.showingIn`). None, or more than one,
 * is said with the kehikot to choose from (`kehikko: <key>`), and nothing is written.
 *
 * What it can do is what "Assign here" in the container does: file one conversation under one
 * place of its own project, and make it that place's own when it had none or `own` was said. It
 * starts, ends and types nothing, and what it writes is undone the same way as a press.
 *
 * `/kehikot-here off` is the container's "Disconnect this conversation" for a conversation that is
 * on screen in none (one in an outside terminal): it is taken off every place, and stays off until
 * somebody assigns it again.
 */

/** What answers start with, so the skill can tell this module's answer from anything else on the port. */
export const SAID = 'Kehikot:'

export interface HereNeeds {
  program: Program
  /** The places pages have on screen in a project, latest first (`Runs.showingIn`). */
  showingIn(projectPath: string): Showing[]
  /** The projects this server knows: where a record is looked for when the program cannot be asked. */
  knownProjects(): string[]
  /**
   * Whether the host holds a folder as a project; `null` when no host answered in time (busy or restarting,
   * Jalez/kehikko#629) — which says nothing about the folder, and is never said as "not a project".
   */
  hostHas(folder: string): Promise<boolean | null>
  /** The record changed under this project: the lists are said again, and the page on `assigned`'s place puts it on screen. */
  told(projectPath: string, assigned?: { key: string; session: string }): void
  env?: NodeJS.ProcessEnv
}

/** What a person can add after `/kehikot-here`: `own`, `kehikko: <key>`, or `off` alone (disconnect it). */
export function readSay(say: string): { own: boolean; kehikko: string | null; off: boolean } | null {
  let rest = ` ${say.slice(0, 200)} `
  let kehikko: string | null = null
  const named = /\skehikko\s*[:=]\s*(\S+)\s/i.exec(rest)
  if (named) {
    kehikko = named[1]!.toLowerCase()
    if (!isKehikkoKey(kehikko)) return null
    rest = rest.replace(named[0], ' ')
  }
  const own = /\sown\s/i.test(rest)
  rest = rest.replace(/\sown(?=\s)/gi, ' ')
  const off = /\soff\s/i.test(rest)
  rest = rest.replace(/\soff(?=\s)/gi, ' ')
  if (rest.trim() || (off && (own || kehikko))) return null
  return { own, kehikko, off }
}

/** A place in words: "writing · space Thesis (sub-spaces Methods + Results)". */
export function placeWords(place: NamedPlace): string {
  return `${place.kehikkoName || 'the kehikko'} · ${placeSpace(place)}`
}

const titleOf = (places: Places, id: string): string => {
  const label = Object.hasOwn(places.sessions, id) ? places.sessions[id]?.label : ''
  return label ? `“${label}”` : 'an untitled conversation'
}

/**
 * Where a conversation is running, as the program says — the folder of an agy process started on it
 * by id (`active` in program.ts) — or else the folder the skill said it runs in (`$PWD` of the
 * command the CLI ran), for a conversation this computer has a record of (`hasRecord`). The CLI
 * keeps no lock that says which process holds a conversation opened another way, so the claimed
 * folder is believed only as far as the rest of `here` checks it: a project the host holds.
 */
async function folderOf(id: string, claimed: string, needs: HereNeeds): Promise<{ folder: string; via: 'running' | 'claimed' } | null> {
  const found = needs.program.find(needs.env)
  if (found.file && (await needs.program.supports(found.file)).lists) {
    const running = await needs.program.active(found.file, needs.env)
    if (running.known) {
      const it = running.active.find((one) => one.session === id)
      if (it?.cwd) return { folder: it.cwd, via: 'running' }
    }
  }
  if (!claimed.startsWith('/') || claimed.length > 4096 || /[\u0000-\u001f]/.test(claimed)) return null
  return hasRecord(id, needs.env) ? { folder: claimed, via: 'claimed' } : null
}

/** The kehikot the record knows in a project, one line each, with what to type. */
function choices(places: Places | null, showing: readonly Showing[]): string[] {
  const lines = new Map<string, string>()
  for (const one of showing) {
    const key = one.place.kehikko && 'key' in one.place.kehikko ? one.place.kehikko.key : null
    if (key && !lines.has(key)) lines.set(key, `/kehikot-here kehikko: ${key}  (${placeWords(one.place)}, on screen)`)
  }
  for (const entry of Object.values(places?.places ?? {})) {
    const key = entry.kehikko && 'key' in entry.kehikko ? entry.kehikko.key : null
    if (key && !lines.has(key)) lines.set(key, `/kehikot-here kehikko: ${key}  (${entry.kehikko?.name || 'a kehikko'})`)
  }
  return [...lines.values()].slice(0, 12)
}

const listed = (lines: readonly string[]): string => lines.map((line) => `\n  ${line}`).join('')

/**
 * The conversation's key in words (protocol 2.96.0): its place token, issued to the host, so a
 * conversation Kehikot did not start can prove which one it is on the kehikko door (`send_message`,
 * `read_messages`). Appended to every answer that leaves the conversation placed. Nothing is added
 * when the conversation has no record or the host did not take the token: a key the host does not
 * hold would only mislead.
 */
async function keyed(said: string, project: string, id: string, place: NamedPlace): Promise<string> {
  const token = tokenFor(project, id, freshToken)
  if (!token) return said
  const kehikko = place.kehikko && 'key' in place.kehikko ? place.kehikko.key : null
  const issued = await issuePlaceToken({ module: ID, token, project, projectId: projectIdAt(project), kehikko })
  /* So its tell_finished, with this key, finds it (protocol 2.99.0). */
  if (issued) rememberPlaced(token, project)
  return issued ? `${said}\n${placeTokenLine(token)}` : said
}

/**
 * Do what `/kehikot-here <say>` asks for the conversation `id`, and say what was done in one
 * answer for the person — always starting with `SAID`. Nothing is written unless it says
 * "Assigned".
 */
export async function here(id: string, say: string, needs: HereNeeds, claimed = ''): Promise<string> {
  if (!needs.program.isId(id)) return `${SAID} That is not an Antigravity conversation’s id, so nothing was assigned.`
  const asked = readSay(say)
  if (!asked) return `${SAID} /kehikot-here takes “own” and “kehikko: <key>”, or “off” on its own, and nothing else. Nothing was changed.`
  const nothing = asked.off ? 'nothing was disconnected' : 'nothing was assigned'

  const where = await folderOf(id, claimed, needs)
  if (!where) {
    return `${SAID} This computer has no record of this Antigravity conversation, so ${nothing}.`
  }
  const root = projectRoot(where.folder)
  const held = root.ok ? await needs.hostHas(root.value) : false
  if (held === null) {
    return `${SAID} Kehikot did not answer in time (it may be busy or restarting), so it could not say whether ${root.ok ? root.value : where.folder} is a project, and ${nothing}. Type /kehikot-here again in a moment.`
  }
  if (!root.ok || !held) {
    return `${SAID} This conversation runs in ${where.folder}, which is not a project in Kehikot, so ${nothing}. Open that folder as a project, or type /kehikot-here in a conversation started in one. To message a project from here, use the kehikko door: set_my_place with project and a space, then send_message.`
  }
  const project = root.value
  const name = basename(project)
  const read = readPlaces(project)
  const places = read.ok ? read.value : null
  if (asked.off) return off(project, id, places, needs)
  const showing = needs.showingIn(project)

  let place: NamedPlace | null = null
  if (asked.kehikko) {
    const key = asked.kehikko
    const onIt = (one: { kehikko: unknown }) => typeof one.kehikko === 'object' && one.kehikko !== null && 'key' in one.kehikko && one.kehikko.key === key
    const shown = showing.filter((one) => onIt(one.place))
    if (shown.length) place = shown[0]!.place
    else {
      const kept = Object.values(places?.places ?? {}).filter((entry) => onIt(entry))
      if (kept.length === 1) place = { ...placeOf(kept[0]!) }
      else if (kept.length > 1) {
        return `${SAID} The kehikko ${kept[0]!.kehikko?.name || key} has ${kept.length} places in ${name} (${kept.map((entry) => placeSpace(entry)).join('; ')}), so nothing was assigned. Open it with the space you mean, and type /kehikot-here again.`
      } else {
        const can = choices(places, showing)
        return `${SAID} No kehikko ${key} with an Antigravity container is known in ${name}, so nothing was assigned.${can.length ? ` Type one of:${listed(can)}` : ''}`
      }
    }
  } else if (showing.length === 1) {
    place = showing[0]!.place
  } else if (showing.length > 1) {
    return `${SAID} ${showing.length} kehikot with an Antigravity container are on screen in ${name}, so nothing was assigned. Say which:${listed(choices(places, showing))}`
  } else {
    const can = choices(places, [])
    return (
      `${SAID} No kehikko with an Antigravity container is on screen in ${name}, so nothing was assigned. Open the kehikko this conversation belongs to and type /kehikot-here again`
      + (can.length ? `, or name one:${listed(can)}` : '.')
    )
  }

  const key = placeKey(place)
  const said = placeWords(place)
  const before = places ?? { version: 1, places: {}, sessions: {} }
  const hadOwn = ownOf(before as Places, key)
  if (homeOf(before as Places, id) === key && (hadOwn === id || !asked.own)) {
    return keyed(
      hadOwn === id
        ? `${SAID} This conversation is already this kehikko’s own (${said}). Nothing changed.`
        : `${SAID} This conversation is already assigned to ${said}; ${titleOf(before as Places, hadOwn!)} is this kehikko’s own. Type /kehikot-here own to make this one its own instead.`,
      project,
      id,
      place,
    )
  }
  const written = assign(project, place, id, { own: asked.own })
  if (!written.ok) return `${SAID} The record could not be written (${written.error}), so nothing was assigned.`
  needs.told(project, { key, session: id })

  const done = !hadOwn
    ? `${SAID} Assigned to ${said}. It’s now this kehikko’s own (it had none).`
    : hadOwn === id
      ? `${SAID} Assigned to ${said}. It is this kehikko’s own.`
      : asked.own
        ? `${SAID} Assigned to ${said}, as this kehikko’s own: it replaced ${titleOf(before as Places, hadOwn)}.`
        : `${SAID} Assigned to ${said}. ${titleOf(before as Places, hadOwn)} stays this kehikko’s own conversation; type /kehikot-here own to make this one its own instead.`
  return keyed(done, project, id, place)
}

/**
 * `/kehikot-here off`: what the container's "Disconnect this conversation" does, for a conversation
 * that is not on screen in one — one running in an outside terminal. It is taken off every place
 * and stays off until somebody assigns it again (`disconnect` in record.ts).
 */
function off(project: string, id: string, places: Places | null, needs: HereNeeds): string {
  const before = places ?? { version: 1 as const, places: {}, sessions: {} }
  const home = homeOf(before, id)
  const listed = Object.values(before.places).some((entry) => entry.sessions.includes(id))
  if (!home && !listed) {
    return isDetached(before, id)
      ? `${SAID} This conversation is already disconnected from every kehikko. Nothing changed; type /kehikot-here in it to connect it to the kehikko on screen.`
      : `${SAID} This conversation is not connected to any kehikko. Nothing changed.`
  }
  const written = disconnect(project, id)
  if (!written.ok) return `${SAID} The record could not be written (${written.error}), so nothing was disconnected.`
  needs.told(project)
  const from = home && Object.hasOwn(before.places, home) ? placeWords(placeOf(before.places[home]!)) : 'its kehikko'
  return `${SAID} Disconnected from ${from}. It belongs to no kehikko now, and nothing connects it again on its own; type /kehikot-here in it to connect it to the kehikko on screen.`
}
