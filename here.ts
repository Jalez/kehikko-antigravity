
import { issuePlaceToken } from 'kehikot-module-protocol/serve'
import { answerHere } from 'kehikot-agent-kit/serve/here'

import { freshToken } from './doorConfig.ts'
import { placeOf, projectIdAt, rememberPlaced, type Showing } from './live.ts'
import { ID } from './manifest.ts'
import { placeKey } from './place.ts'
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

/**
 * Do what `/kehikot-here <say>` asks for the conversation `id`, and say what was done in one answer for the
 * person: the agent kit's (`answerHere`), in this module's words, with where this program says the
 * conversation runs (`folderOf`) and this module's record.
 */
export function here(id: string, say: string, needs: HereNeeds, claimed = ''): Promise<string> {
  return answerHere<NamedPlace, Places['places'][string], Places>(id, say, {
    words: {
      command: '/kehikot-here',
      aConversation: 'an Antigravity conversation',
      aContainer: 'an Antigravity container',
      notFound: 'This computer has no record of this Antigravity conversation',
    },
    isId: (one) => needs.program.isId(one),
    where: (one) => folderOf(one, claimed, needs),
    projectRoot,
    hostHas: (folder) => needs.hostHas(folder),
    readPlaces,
    showingIn: (project) => needs.showingIn(project),
    placeOf,
    placeKey,
    placeSpace,
    homeOf,
    ownOf,
    isDetached,
    assign: (project, place, one, options) => assign(project, place, one, options),
    disconnect: (project, one) => disconnect(project, one),
    told: (project, assigned) => needs.told(project, assigned),
    issueKey: async (project, one, kehikko) => {
      const token = tokenFor(project, one, freshToken)
      if (!token) return null
      const issued = await issuePlaceToken({ module: ID, token, project, projectId: await projectIdAt(project), kehikko })
      /* So its tell_finished, with this key, finds it (protocol 2.99.0). */
      if (issued) rememberPlaced(token, project)
      return issued ? token : null
    },
  })
}
