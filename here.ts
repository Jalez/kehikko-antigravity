import { spaceHereCommand } from 'kehikot-agent-kit/page/space-here'
import { moduleHere, type HereNeeds as Needs, runningFolder } from 'kehikot-agent-kit/serve/here'

import { freshToken } from './doorConfig.ts'
import { placeOf, projectIdAt, rememberPlaced, type Showing } from './live.ts'
import { ID } from './manifest.ts'
import { placeKey } from './place.ts'
import { placeSpace } from './spaces.ts'
import { hasRecord, type Program } from './program.ts'
import * as record from './record.ts'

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

export type HereNeeds = Needs<Program, Showing, NodeJS.ProcessEnv>

async function folderOf(id: string, claimed: string, needs: HereNeeds): Promise<{ folder: string; via: 'running' | 'claimed' } | null> {
  const found = needs.program.find(needs.env)
  const running = await runningFolder(id, found, needs)
  if (running) return running
  if (!claimed.startsWith('/') || claimed.length > 4096 || /[\u0000-\u001f]/.test(claimed)) return null
  return hasRecord(id, needs.env) ? { folder: claimed, via: 'claimed' } : null
}

/**
 * Do what `/kehikot-here <say>` asks for the conversation `id`, and say what was done in one answer for the
 * person: the agent kit's (`answerHere`), in this module's words, with where this program says the
 * conversation runs (`folderOf`) and this module's record.
 */
export function here(id: string, say: string, needs: HereNeeds, claimed = ''): Promise<string> {
  return moduleHere<record.NamedPlace, record.Places['places'][string], record.Places>(id, say, needs, {
    words: {
      command: spaceHereCommand('/'),
      aConversation: 'an Antigravity conversation',
      aContainer: 'an Antigravity container',
      notFound: 'This computer has no record of this Antigravity conversation',
    },
    where: (one) => folderOf(one, claimed, needs),
    module: ID, record, freshToken, projectIdAt, rememberPlaced, placeOf, placeKey, placeSpace,
  })
}
