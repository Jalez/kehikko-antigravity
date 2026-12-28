import { type HistoryNeeds } from 'kehikot-agent-kit/record/context-history'
export { type Started, type Told, type Said, SAID_CHANGES, boardToldOf, readTold, writeTold, toldWords } from 'kehikot-agent-kit/record/context-history'
import { researchLine } from 'kehikot-module-protocol'
import { type DoorsAsked, type HostPlace } from './doorConfig.ts'
import { ID } from './manifest.ts'
import { type Program } from './program.ts'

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

export type ContextNeeds = HistoryNeeds<Pick<Program, 'isId' | 'settled'>, DoorsAsked, HostPlace>

export type ContextEvent = 'SessionStart' | 'PreInvocation'
export const EVENTS: readonly ContextEvent[] = ['SessionStart', 'PreInvocation']

/** What a hook prints for the CLI to add to the conversation: one system message, kept across turns. */
export interface HookAnswer {
  injectSteps: [{ systemMessage: { systemMessage: string } }]
}

/** The answer that carries `text`. */
export const answerOf = (text: string): HookAnswer => ({ injectSteps: [{ systemMessage: { systemMessage: text } }] })

/** How often, and how far apart, a filing waits for Antigravity's record of a prompt just sent. */
export { FILE_TRIES, FILE_EVERY } from 'kehikot-agent-kit/record/context-history'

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
