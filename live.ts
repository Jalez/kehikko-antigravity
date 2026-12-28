import { questionFilter, quoted, TELL_ENV, type UpgradeServer, tellCommand, noticeAsks, projectWatcher, localServer, RESUME_SETTING } from 'kehikot-agent-kit/serve/session-server'
import { sameProject, projectIdAt } from 'kehikot-agent-kit/record/live-files'
import { LocalRuns } from 'kehikot-agent-kit/run/session-runs'
import { CLOSED, opening as parseOpening, type Opening as Frame, type Showing, type Follower as LiveFollower, type Metered as LiveMetered, type RunsOptions as LiveOptions, placedActivity, singlePlace, uncheckedLine as unchecked } from 'kehikot-agent-kit/run/opening'
import { sessionActivity } from 'kehikot-agent-kit/record/activity'

import { type ForegroundRun, openedTurn, foregroundLaunch } from 'kehikot-agent-kit/run/lifecycle'

import { change as changeAttachment } from './recordStorage.ts'
import { attachedIds } from 'kehikot-agent-kit/record/belong'

import { type AgentMessage, PREPARE_SAYS, restartOf, resumeLine, type DeliveryState, DECISION_EVENT, STALLED_EVENT, TURN_KINDS, turnEnd, turnReminder, type TurnKind, type TaskStep } from 'kehikot-module-protocol'
import { inboxDecisions, decisionRows, decisionPriority } from './decisions.ts'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Duplex } from 'node:stream'

import { saidName } from './names.ts'

import type { PostingAsked } from 'kehikot-agent-kit/serve/posting'
import { inFolders } from 'kehikot-agent-kit/serve/folder'

import { type Notice } from 'kehikot-agent-kit/run/live'

import { type Waiting } from 'kehikot-agent-kit/serve/needs-you'
import { checkFolder } from './runFolder.ts'
import { askHost, messageDelivery, mintTicket, pasted, sameTicket, type DeliverySession } from 'kehikot-module-protocol/serve'

import { contextOf, readStatus, type Context, type StatusSaid } from './meter.ts'
import { placeKey } from './place.ts'
import { placeSpace } from './spaces.ts'
import { type CutOff, cutOffs, cutOffWords, lastPrompt, midTurn } from './cutoff.ts'
import { LABEL_CHARS, PROGRAM, TELLS, headOf, home, learnSession, learnedSession, learnTitle, oscEvents, recordFile, vouch, type Able, type Active, type ActiveStatus, type HookGroup, type Program, type State } from './program.ts'
import { PLACE_TOKEN, recordedFolder, assign, attach, born, readsOnly, startedForSpace, byToken, follow, homeOf, isDetached, isPlaceless, placeAt, markSession, markSessions, note, projectRoot, readPlaces, readRefusedFolders, readSettings, recordedIds, sighted, tokenFor, type NamedPlace, type Places } from './record.ts'
import { readKeptGuards, writeKeptGuards } from './restarted.ts'

import { GUARD_MATCHER, GUARD_TIMEOUT, contextScriptIn, guardScriptIn, removeKit, sessionKit, sweepKits, writeHooks, writeSettings, writeUnguarded } from './skills.ts'
import { askedProviders, keptAt } from './workQueue.ts'
import { extraFolders, folderFlags, refusedLine } from './folders.ts'
import { SPACE_RUN_YOURS, sessionFlags } from './settings.ts'
import { configDirOf, freshToken, hostDoors, withOwnDoor, hostPlace } from './doorConfig.ts'
import { type Found, type Told } from './research.ts'
import { ID } from './manifest.ts'

import { answerOf, CLEAR, type GuardNeeds, context, guard, readTold, unguardedHook, type HookAnswer, type Said, type ToolAnswer } from './context.ts'

export { type Fenced, fenced, sayable } from 'kehikot-agent-kit/run/fence'
import { placeOf } from 'kehikot-agent-kit/run/place'

import { type Viewers } from 'kehikot-agent-kit/run/viewers'

export { placeName, readPlace, placeOf } from 'kehikot-agent-kit/run/place'
import { type Refusal } from 'kehikot-agent-kit/run/project'
export { type RecordedPlace, type Refusal, movedWord, runHome, type Elsewhere, elsewhereOf } from 'kehikot-agent-kit/run/project'
import { type ActivityRow, endOf } from 'kehikot-agent-kit/run/rows'
export { type ActivityRow, endOf, needsYou } from 'kehikot-agent-kit/run/rows'

export { type Pty, type Spawn, type Screen, type Viewer, type Connection, type Held } from 'kehikot-agent-kit/run/pty'

/** What git says of one folder's work (the protocol's `SessionFacts`). */

/**
 * The sessions that are running, and the socket a page watches one through.
 *
 * ## What is different from Terminal, and it is the point of this file
 *
 * In `kehikko-terminal` a shell lives exactly as long as its socket: the page
 * closes, the socket closes, the pty is killed. That is right for a shell and
 * wrong here. What runs in this pty is an agent that may be twenty minutes
 * into something, and a page reload — which the plumbing does by itself when
 * it finds the page older than its server, and Vite's client does on its own
 * — would end it mid-edit.
 *
 * So a session is owned by THIS PROCESS, not by a socket. A socket is a
 * viewer: it attaches, is sent the screen as it stands, then follows along,
 * and when it goes away nothing else happens. The screen it is sent comes
 * from a second emulator kept here, headless, fed every byte the pty
 * produces — the same arrangement a code editor uses to bring a terminal back
 * after its window reloads. A viewer that returns sees what it would have
 * seen had it never left.
 *
 * A session ends when the program in it exits, when a person ends it from the
 * list, or when this process stops. Never merely because nobody is looking:
 * an agent at work is left to finish.
 *
 * ## There is no limit, and nothing is ever refused for room
 *
 * A place has its session, and going to the place opens it — every time,
 * however many others are running. There used to be a bound here (six), and
 * at it every open was refused and the person was shown a list and asked to
 * end something. Nobody had asked for that, and it locked a person out of
 * their own work: the app does not make a person do its housekeeping. So
 * there is no count anywhere in this file, and no open is refused because of
 * what else is running.
 *
 * What keeps the number of processes down is quiet, and is not a person's
 * business. Two things are ended without anybody choosing, and neither loses
 * anything:
 *
 *  - what was never a session — opened by looking at a place, never typed
 *    into, never recorded — a moment after nobody is looking
 *    (`UNTOUCHED_GRACE`);
 *  - a session nobody is looking at that has been done with its turn for a
 *    long time (`QUIET_REST`). It is a process put away, not a conversation:
 *    a session is resumable by id, and the next visit to its place starts
 *    the program again on the same one, without a question and without a
 *    message.
 *
 * Never one somebody has on screen, never one that is working, and never one
 * that is waiting for an answer.
 *
 * ## Told, not read
 *
 * Whether a session is working, waiting for the person or done with its turn
 * is something the program SAYS (`reports` in program.ts): at each of those
 * moments it runs `tell.sh`, which posts one word to this process over
 * loopback. Nothing here reads a screen to guess at it.
 *
 * What stands behind that word:
 *
 *  - **A secret per run**, minted here when the pty is started and handed to
 *    it in the environment — never on a command line, never in a file. A
 *    report is taken only when it names a running session AND carries that
 *    session's own secret. Everything the program starts inherits the
 *    environment, so the agent in the pty and whatever a project's own hooks
 *    run can read it: the most either can do with it is misstate the state of
 *    the one session they are already inside. It cannot speak for another
 *    session, and it opens no other door — it is not the page's ticket.
 *  - **Only an event's name is heard.** A name this program does not use is
 *    dropped. Nothing a report carries is stored, shown or logged, so a
 *    report cannot put a sentence in front of a person.
 *  - **A report cannot ask for anything.** The most a false one does is move
 *    a dot, send one notice about its own session, or keep its own process
 *    from being put away. Notices are rationed (`NOTICES_AT_ONCE`), so it cannot
 *    fill a panel either.
 *
 * Two things the program does not report are covered from this side, and
 * both are in `program.ts` at length: a person typing into a session that
 * was waiting for them has answered it, and a session called working that
 * has printed nothing for minutes is not (`STALE_WORK`).
 *
 * A program too old to report, or one whose reports never arrive, has no
 * state. Everything else is as it was, including the rule that used to be
 * the only one: put away after a long silence.
 *
 * When this process stops, what stops with it is the pty of each run, and the
 * Antigravity process in it: a session's hooks and doors are per-run settings, and
 * Antigravity runs a session with per-run settings in its own process rather than on
 * its shared background server (see `fresh` in program.ts). The next open of
 * the place resumes it by id. What a restart cut off mid-turn is looked for
 * when a project is first named (`recover`).
 *
 * ## A conversation that is already open somewhere else
 *
 * A session this process started is found in `runs`, and a second viewer is
 * put on it. One it did NOT start — open in another terminal, an editor, the
 * Antigravity app — is asked about before every resume (`active` in program.ts:
 * which process holds the conversation's lock file). Open elsewhere, nothing
 * is started and the page asks; only a person's "open it here anyway" resumes
 * it, and Antigravity, which keeps no lock on one, then has it open twice. When the program cannot be asked, it is resumed
 * as before, and that is SAID. Nothing here stops, signals or takes over a
 * process this module did not start.
 *
 * ## The fence
 *
 * Unchanged from Terminal, whose `shell.ts` argues it at length: loopback
 * bind, `Origin` and `Host` checked on the upgrade, and the ticket this
 * process printed into its own page carried in the socket's first frame, with
 * nothing started until that frame has been read. It keeps other pages out.
 * It does not keep out a program already running as this user, which could
 * run `agy` itself without asking.
 *
 * What a socket can ask for is narrower than there: not a shell, but this one
 * program, in a folder that exists, on a session id this module minted or the
 * program already holds for that folder — and, once, the vendor's installer
 * when the program is missing. No argument arrives over the wire.
 */

export const TICKET = mintTicket()

/** What the program is told it is running in. */

/** How much of what scrolled past a returning viewer is given back. */

/**
 * How long a session nobody is looking at is left before its process is put
 * away — once it is done.
 *
 * Each running session is an agent holding a few hundred megabytes, and a
 * session keeps running when a person looks elsewhere, so one would
 * accumulate for every place ever worked in. The ones worth keeping are the
 * ones in the middle of something, and which those are is no longer guessed
 * at: the program says (see "Told, not read", and `rest` for the rule). A
 * session that has FINISHED its turn, and has been left alone for this long
 * since, is put away. One that is working, or waiting for an answer, never
 * is.
 *
 * Half an hour, so that a person who stepped away from a place mid-thought
 * comes back to the same process: to the line they had typed and not sent.
 *
 * ## When the program says nothing: silence, as before
 *
 * A copy too old to report, and a session whose reports do not arrive, are
 * judged the way every session used to be — by how long the program has
 * printed nothing:
 *
 *  - Waiting at its prompt, Antigravity prints NOTHING. Measured on 2.1.296:
 *    started in a pty, brought to its prompt, nothing typed, and every byte
 *    it printed in twenty minutes timed. There were 1133 of them, and the
 *    last came eleven seconds after it started.
 *  - Working, it draws a spinner and a running clock for as long as a turn
 *    or a tool lasts: several writes a second (the numbers are at
 *    `STALE_WORK`, below).
 *
 * There the time is counted from the last byte the program printed, the last
 * thing a person typed, or the moment the last person looked away —
 * whichever is latest. It is the weaker rule and it is known to be: a
 * question left on screen is as silent as a prompt, and under this rule is
 * put away with it. That is what being told is for.
 *
 * What is put away is the process. The conversation is the program's record,
 * and the next visit to the place resumes it by id (`open`, below).
 * `KEHIKOT_ANTIGRAVITY_QUIET_MS` moves it; it is not a limit anybody can run into.
 */
export const QUIET_REST = Math.max(1_000, Math.trunc(Number(process.env.KEHIKOT_ANTIGRAVITY_QUIET_MS) || 30 * 60_000))
/** The script a session's program runs to report (see "Told, not read"). */
const TELL = join(import.meta.dirname, 'tell.sh')
/** The environment a report is made from. Read by `tell.sh` and by nothing else. */
export { TELL_ENV }

/** A word in single quotes for `/bin/sh`, whatever is in it. Used for one thing: this module's own path. */
export { quoted } from 'kehikot-agent-kit/serve/session-server'

/** The line the program is to run for one event. The event is a name out of `program.ts`, never anything heard. */
export const tellLine = tellCommand(TELL)

/** What Compact and Clear type at the prompt: Antigravity's own slash commands, exactly as a person types them (both measured on 0.164.0). */
export { COMMANDS, type Command, TYPING_QUIET_MS } from 'kehikot-agent-kit/run/live'
/** How long after a command's text its Enter is typed: Antigravity's command menu settles on what was typed first (measured on 2.1.310). */
/** How often sessions are looked at for the reminder after a stall (`remindStalls`), in ms. */

const ENTER_AFTER = 250
/** How recently a conversation was used for a message to resume it when it is asleep: older unread messages are never unread (`MESSAGES_UNREAD_MS`). */

/** How long a session resumed for a message is given to come to its prompt before what came is typed. */

/**
 * How long a task's new conversation is given to take its brief (`task`), and how often it is asked. It
 * runs after `start` answered (protocol 2.99.0). Two minutes: a computer full of builds takes the CLI well
 * past the 10 s this was to boot, and a start called failed too early is started again while the first
 * one works. Still bounded, for somebody is to be told that it asks something, and far under the hour the
 * host keeps a task for its report. Its record is written when it says its id, however late.
 */
export const TASK_SETTLE_MS = 120_000
const TASK_SETTLE_EVERY = 250
/**
 * A line sent to a session and taken: how long a sighting of the prompt has to come after the line
 * to count (a status line may still draw the prompt while the turn begins), and how long after the
 * line silence means it is still at its prompt — a line that starts a turn is said to be one at
 * once (its hook or its terminal report), and one that starts none (a command of its own screen) is
 * said as nothing.
 */
const TAKEN_AFTER = 5_000

/** Where each OSC 7501 report (program.ts, `oscEvent`) says the session is. */
const OSC_WHERE: Record<string, ActiveStatus> = { OscIdle: 'idle', OscWorking: 'busy', OscBlocked: 'waiting', OscDone: 'idle' }

/**
 * The one sentence this module ever sends a conversation, and only one that a restart cut off
 * mid-turn (see `recover`): once per interruption, behind the person's setting "Resume
 * conversations cut off by a restart", which is on unless they turned it off.
 */
export const RESUME_LINE = resumeLine()
/** The setting's words, as the page draws them. */
export { RESUME_SETTING }
/** How much of the end of a transcript is read for it. */

/** How long after an Inbox line's `since` a conversation's going to work is still the program's own answer: the agent kit's. */
export { ENGAGED_GRACE } from 'kehikot-agent-kit/run/watch'

/**
 * Why a socket was closed, as a number the page can act on. The sentence
 * beside it is for a person; the number is what decides what is drawn.
 */
export { CLOSED }

/* ------------------------------------------------------------------------ *
 * The fence, as pure functions (see kehikko-terminal/shell.ts for the essays)
 * ------------------------------------------------------------------------ */

/** The first frame a page sends, before anything is started. */
export type Opening = Frame

export function opening(raw: unknown, ticket: string = TICKET): Opening | string {
  return parseOpening(raw, ticket, PROGRAM)
}

/* ------------------------------------------------------------------------ *
 * The runs
 * ------------------------------------------------------------------------ */

export interface Run extends ForegroundRun<State, Told, Found, Active, ActiveStatus> {
  /** A hook reported a turn of it (`heard`). */
  hooked?: true
  /**
   * What it waits for while it needs the person: the question its question tool asks (`AskUser`, tell.sh). Null when
   * the program did not say — a permission prompt, which OSC 7501 reports without its tool — and once it moves on.
   */
  waiting?: Waiting | null
  /**
   * Kehikot started it for a space (`task`): it runs in the person's mode for those (`spaceRunMode`, `Program.permits`),
   * and the record keeps it once the conversation is recorded, so every resume does too. Never from a page.
   */
  task?: true
  /** How long after a line sent this `status` has to be said to count (0: said by the program as it changed; `TAKEN_AFTER`: a sighting). */
  statusTaken: number
}

/** The id in `<projectPath>/.kehikot/project.json`, read with the protocol's `readProjectFile`, or null. Never throws. */
export { projectIdAt } from 'kehikot-agent-kit/record/live-files'

/** Whether a run belongs to the project at `root` (the kit's `sameProject`, which says how): the project's id and whether its folder is there, read off this disk. */
export { sameProject } from 'kehikot-agent-kit/record/live-files'

/**
 * The line put on a terminal's first row when a session was resumed without
 * the program having been asked whether it was already running. Dim, one
 * line, and only ever for a copy that cannot be asked.
 */
export { uncheckedLine } from 'kehikot-agent-kit/run/opening'
const uncheckedLine = unchecked

/**
 * Something worth telling a person who is not looking: a session of theirs
 * came to need them, or finished.
 *
 * It is raised here and said by a page, because only a page can speak to a
 * host (the wire is `postMessage`), and it carries no sentence: the page
 * writes one from these fields. What a person wrote — the session's label,
 * the names of the place — is theirs; nothing in it came from a report.
 */
export type { Notice } from 'kehikot-agent-kit/run/live'

/** One session's state, as a feed says it: the agent kit's. */
export type { Stated } from 'kehikot-agent-kit/run/watch'

/**
 * One session as the host's activity list says it (protocol 1.5.0, `activity.set`): the
 * server knows every running session's state, label and place, so it is the one that
 * writes the list, and a page only passes it on. The shape is the protocol's `ActivityItem`.
 */
/**
 * The keys this process gave conversations it placed but does not run (its adopt command, protocol
 * 2.96.0), by key: the project they are in. How `tell_finished` with a `placeToken` (protocol 2.99.0)
 * finds an adopted conversation's record without being told the project. The records are read too.
 */
export const placeEntryFor = singlePlace<Places>(homeOf, attachedIds)

/** A key given to a conversation placed here (here.ts). */

/**
 * The COMPLETE list of the sessions whose state is known, most urgent first: needs you,
 * working, then finished by recency. A session with no state said is not in it. More than
 * 64 are cut from the end (the finished, oldest first). The label is clipped here, since
 * the protocol refuses a long one; a place with more than 16 parts leaves them out and
 * keeps the epic and the kehikko.
 */
const { placedKeys, rememberPlaced, activityRows, currentActivity, recordRows, tellAdopted, tellVouched, tellUnheard } = placedActivity(sessionActivity<Run, Places, CutOff>, {
  PLACE_TOKEN, readPlaces, byToken, tokenFor, homeOf,
  module: ID, sameProject, saidName, endOf, placeEntryFor, placeAt, placeSpace,
  decisionRows, decisionPriority, cutOffWords, useRecordedTitle: false,
})
export { rememberPlaced, activityRows, recordRows }

/** A turn's end that needs the person, as a notice says it: the event's words, then its own. */
export { noticeAsks } from 'kehikot-agent-kit/serve/session-server'

/** Whether a task's conversation took its brief: Antigravity named it, which it does from its first prompt on, or a hook reported a turn. */
const took = (run: Pick<Run, 'hooked' | 'settled'>): boolean => run.settled !== null || run.hooked === true

/** Whether a conversation has had a turn: heard working or finishing, or recorded by the program, which it is from its first prompt on. */
/**
 * What a session waits for, from its question tool's `PreToolUse` input (`toolCall: { name: 'ask_question', args }`):
 * the question, when its arguments say one. Null otherwise: the item then says it can't tell (the kit's `needsYouDetail`).
 */
export function waitingOf(payload: unknown): Waiting | null {
  const args = (payload as { toolCall?: { args?: Record<string, unknown> } } | null)?.toolCall?.args
  const said = args ? [args.question, args.prompt, args.text].find((one): one is string => typeof one === 'string' && one.trim() !== '') : undefined
  return said ? { question: said } : null
}

/** Whether a conversation has had a turn: heard working or finishing, or recorded by the program (the kit's `record/restart`). */
export { hadTurn } from 'kehikot-agent-kit/record/restart'

/** Only the sole attached session can represent a place in the Inbox. */

/** The last `most` bytes of a file, as text. Empty for anything that cannot be read. */

/**
 * A background session that belongs to one of a project's places and that no run here is a view
 * of: the agent kit's (`Unviewed`, run/watch), in the shape the Claude module shares. Antigravity runs
 * none: `active` never lists a `background` kind, so this list stays empty.
 */
export type { Unviewed } from 'kehikot-agent-kit/run/watch'

/** One page's place, as it said it (see `Runs.show`). */
export type { Showing } from 'kehikot-agent-kit/run/opening'

/** Something following along: every change of state, and — when it asked for them — notices. */
export interface Follower extends LiveFollower<Context> {}

/** A session's context, as it is said to a page: the session, and its context or null for none known. */
export interface Metered extends LiveMetered<Context> {}

/** What the feed's `sessions` event says: the project whose record changed, and — from `/kehikot-here` — where which conversation was connected. */
export type { SessionsChanged } from 'kehikot-agent-kit/run/opening'

export interface RunsOptions extends LiveOptions<Program, GuardNeeds['posting']> {
  subagentTask?(agent: string): Promise<string | null>
}

export class Runs extends LocalRuns<Run, Places, Context, ToolAnswer | typeof CLEAR> {
  protected readonly services = { module: ID, token: PLACE_TOKEN, readPlaces, readSettings,
    tokens: { root: projectRoot, placeKey, placeAt, homeOf, byToken, exists: existsSync, readTold },
    files: { headOf, recordRows, mark: markSession, markAll: markSessions, entryOf: placeEntryFor, idsOf: recordedIds, transcript: recordFile, stat: (file: string) => stat(file), cutOffs, lastPrompt, midTurn },
    readKeptGuards, writeKeptGuards, placedKeys, byToken, markSession, tellAdopted, tellVouched, tellUnheard, currentActivity,
    isDetached, homeOf, assign, attach, rejectSwitchedStop: true,  seen: () => [], freshToken, changeAttachment, learnedSession, isPlaceless, placeEntryFor, removeKit, follow, placeKey, projectRoot, learnSession }
  protected readonly program: Program
  /** Who has a run on screen, the pages following along, and what a person's keys and looks do (the kit's `Viewers`, over `viewersPort`). */
  protected readonly viewed: Viewers<Run, Places, Follower, Notice, Showing>
  /** Every session's transcript, read as it grows, for its context (meter.ts). */
  /** What each conversation's status line last said (status.sh), by conversation: its context, for the meter. */
  private readonly statuses = new Map<string, StatusSaid>()
  constructor(protected readonly options: RunsOptions) {
    super(options, { prefix: 'antigravity', name: 'Antigravity', quiet: QUIET_REST, saidName, noticeAsks, leavingQuestion: run => { run.waiting = null } })
    /* Every conversation is asked of its program in the folder it ran in (the kit's `inFolders`), the project for one with none. */
    this.program = inFolders(options.program ?? PROGRAM, (projectPath, id) => this.folderFor(projectPath, id))
    this.viewed = this.followSessions({ sameProject, root: projectRoot, sight: sighted, took })
    const listing = this.listing(this.program, hostDoors, withOwnDoor, path => extraFolders(readSettings(path).folders, path))
    this.initialize({
      ...this.guardRecord(),
      /* Written for any token; read back only for one this module gives out. */
      guardsFile: (token, to) => (to === 'read' && !PLACE_TOKEN.test(token) ? null : this.keptGuardsFile(token)),
      guarded: (session, token, input, direct, posting) =>
        guard(
          { session, token, input, direct, posting },
          this.fileGuardOptions(this.program, asked => (this.options.place ?? hostPlace)(asked), this.options.posting),
        ),
      guardsWhat: 'call',
    }, listing, options,
      [options.services, () => keptAt(join(configDirOf(options.configBase), 'work-queue.json')), unguardedHook, writeUnguarded])
  }

  /* ---------------------------------------------------------------- *
   * The context meter, and Compact and Clear
   * ---------------------------------------------------------------- */

  /** A session's context, from what its own status line last said (meter.ts). Null when it has said nothing. */
  async contextOf(_projectPath: string, session: string): Promise<Context | null> {
    if (!this.program.isId(session)) return null
    return contextOf(this.statuses.get(session) ?? null)
  }

  /**
   * Where a run stands, for Compact and Clear (`readiness`) and for a message typed into it
   * (protocol 2.48.0, `DeliveryState`): idle at its prompt, busy with a turn (or a line just sent),
   * asking the person, with text the person typed and has not sent, or not known — with the
   * sentence Compact and Clear say for each.
   */
  standing(run: Run): { state: DeliveryState; why: string } {
    return this.promptStanding(run)
  }

  /**
   * Type messages (`typedMessages`: Kehikot's frame around each sender's words) into a session's
   * prompt as one bracketed paste and send it, through the pty the person's keys go to, exactly as
   * Compact and Clear are typed. Only at its prompt. Never while it works: Antigravity would
   * keep each line and run every one as a turn of its own after the turn, when the session had long read
   * what it says (Jalez/kehikko#1066). A working session hears its messages during the turn (`PreInvocation`),
   * and what it was not told is typed together once it is back at its prompt. Never into a question on
   * screen or text the person has not sent. False when it cannot be now, and the loop tries again later.
   */
  deliver(key: string, text: string, messages: readonly AgentMessage[] = []): boolean {
    const run = this.runOf(key)
    if (run && !this.canDeliver(run)) return false
    if (!run || run.rested) return false
    if (this.deliveryState(run) !== 'idle' || !text.trim()) return false
    const now = this.now()
    run.prompt = { chars: 0, sentAt: now + ENTER_AFTER }
    run.stirredAt = now
    run.reminder.typed(now)
    this.typeAtPrompt(run, pasted(text))
    const session = run.settled
    if (session && messages.some(one => one.answerItem)) this.resolve(run.projectPath, session, entry => inboxDecisions(entry, session, messages, now))
    this.log(`antigravity: a message came for ${run.settled ?? run.id}, idle at its prompt; typed into it`)
    return true
  }

  /**
   * Start a NEW conversation for one of Kehikot's own tasks (`agent.tasks`, adopt.ts): the way a place
   * starts one, with no viewer, and `brief` as its first prompt (`-i`, `fresh` in program.ts). Filed
   * under `place` by itself once Antigravity says its id (`settle` → `born`), like any conversation
   * started at a place.
   *
   * The brief is the first prompt on the command line. Antigravity may ask the person something before
   * it takes one (whether to trust the folder), and it is Antigravity that holds the brief until then:
   * nothing is typed here, so nothing is ever typed into that question. It has the brief when its hooks or
   * its status line named the conversation, or a hook reported a turn (`took`); `working` on the
   * terminal alone (OSC 7501) is not taken for that. One that has not within the wait is a failure, in
   * words, and goes on running for the person to answer; one that ends first (answered no, this module
   * stopping) takes the brief with it. A copy that takes no hooks names nothing, and its task is a failure that says so.
   */
  /**
   * The folder a conversation runs in when it is not its project (the kit's `inFolders`): its live run's, else the one
   * its record kept at birth (`folder`), else null — the project, as for every conversation recorded before.
   */
  folderFor(projectPath: string, id: string): string | null {
    for (const run of this.runs.values()) {
      if (run.what === 'session' && (run.settled === id || run.id === id) && run.folder) return run.folder
    }
    return recordedFolder(projectPath, id)
  }

  /**
   * The flags a conversation started for a space is run with: the person's "Permission mode for runs that spaces start"
   * (`spaceRunMode`), when this copy lists that mode. One it does not list is said in the log, and the run gets the
   * person's own default (the project's Agent mode, their Antigravity settings) rather than not running.
   */
  private spaceRunFlags(projectPath: string, able: Able): string[] {
    const mode = readSettings(projectPath).spaceRunMode
    if (mode === SPACE_RUN_YOURS || !this.program.permits) return []
    const flags = this.program.permits(mode, able)
    if (!flags.length) this.log(`antigravity: this ${this.program.name} does not list the mode "${mode}", so a run for a space starts in your own default mode`)
    return flags
  }

  async task(projectPath: string, place: NamedPlace, brief: string, title = '', waitMs = TASK_SETTLE_MS, given?: string, step?: TaskStep, prepare = false, folder?: string | null, placeless = false): Promise<{ ok: true; session: string } | { ok: false; why: string }> {
    const root = projectRoot(projectPath)
    if (!root.ok) return { ok: false, why: root.error }
    this.know(root.value)
    /* The id `start` already answered (protocol 2.99.0): the run is found by it from the start. */
    const id = given ?? this.program.newId()
    /* A brief that starts with a dash would be read as a flag: one space in front of it is not. */
    /* One that only reads is told so first (protocol 2.126.0); its plan mode and sandbox are what hold it. */
    const said = prepare ? `${PREPARE_SAYS.brief}\n\n${brief}` : brief
    const line = said.startsWith('-') ? ` ${said}` : said
    const run = await this.start(root.value, id, { what: 'session', projectPath: root.value, projectId: projectIdAt(root.value), place, session: null, unwatched: true, cols: 120, rows: 40, ...(folder ? { folder } : {}) }, line, { prepare, task: true, placeless })
    if ('code' in run) return { ok: false, why: run.why }
    run.title = title
    if (step) run.step = step
    this.taskIds.add(id)
    while (this.taskIds.size > 512) this.taskIds.delete(this.taskIds.values().next().value!)
    const until = this.now() + waitMs
    for (;;) {
      const ended = run.ended
      await this.settle(run).catch(() => {})
      if (took(run)) return { ok: true, session: run.settled ?? run.id }
      if (ended) return { ok: false, why: `${this.program.name} ended before it took the task. Start the task again.` }
      if (this.now() >= until) break
      await new Promise((done) => setTimeout(done, TASK_SETTLE_EVERY))
    }
    this.log(`antigravity: ${id} has not said within ${Math.round(waitMs / 1000)} s that it took its task`)
    if (run.secret === null) return { ok: false, why: `This ${this.program.name} does not tell Kehikot what it does (it takes no hooks), so it is not known whether it took the task. Open the conversation and look before starting it again.` }
    return { ok: false, why: `${this.program.name} has not said that it took the task. It may be asking you something first, such as whether to trust this folder: open the conversation and answer it, and the task is then given, once. If it ends first, start the task again.` }
  }

  /** A conversation a host just filed under another place (`bring`, hostServices.ts): the run holding it takes it at once (the kit's `holding`). */
  holding(session: string, place: NamedPlace | null): boolean {
    return this.tokens.holding(session, place)
  }

  /**
   * Where a conversation is, for the page that shows just that one (`agent.tasks`' view): the project and
   * place of the run holding it, else of the record of a project this server knows that files it. Null
   * when neither does.
   */
  taskTarget(session: string, projectPath: string | null = null): { projectPath: string; projectId: string | null; place: NamedPlace } | null {
    if (!this.program.isId(session)) return null
    const run = this.find(session)
    if (run && !run.ended) {
      const place = run.at ?? run.place
      if (place) return { projectPath: run.projectPath, projectId: run.projectId, place }
    }
    /* Protocol 2.121.0: ANY conversation this module keeps, by its own id. The project the host's greeting names is
       read first, and there a conversation its record names at no place is found too (opened at no place). */
    if (projectPath) {
      const read = readPlaces(projectPath)
      if (read.ok && recordedIds(read.value).includes(session)) {
        const home = homeOf(read.value, session)
        const entry = home && Object.hasOwn(read.value.places, home) ? read.value.places[home]! : null
        return { projectPath, projectId: projectIdAt(projectPath), place: entry ? placeOf(entry) : { epic: null, parts: [], kehikko: null } }
      }
    }
    for (const project of this.knownProjects()) {
      const read = readPlaces(project)
      if (!read.ok) continue
      /* By its id: a task started with no place has no home, and is found all the same (Jalez/kehikko#827). */
      if (!Object.hasOwn(read.value.sessions, session)) continue
      const home = homeOf(read.value, session)
      const entry = home && Object.hasOwn(read.value.places, home) ? read.value.places[home]! : null
      return { projectPath: project, projectId: projectIdAt(project), place: entry ? placeOf(entry) : { epic: null, parts: [], kehikko: null } }
    }
    return null
  }

  /** A terminal retains its launch credentials across /resume. Do not fall back
   * to the saved owner while another conversation is using the terminal. */
  switchedToken(token: string): boolean {
    return [...this.runs.values()].some(run => !run.ended && run.token === token && run.switchedTo)
  }

  /**
   * A session's own hook asking what it is to be told (`POST /api/context`, see context.ts): its
   * place and the modules on its kehikko at a start, what changed at a prompt — and the
   * conversation filed under the place it was started at when it belongs nowhere yet.
   */
  async context(event: string, session: string, token: string | null, prompt?: string): Promise<HookAnswer | null> {
    /* A run here whose process starts another conversation (`/clear`, `/resume` in it) follows it now,
       before the conversation is filed and pages are told: from the hook of its own plugin. */
    const run = token && PLACE_TOKEN.test(token) ? [...this.runs.values()].find((one) => one.what === 'session' && !one.ended && one.token === token) : undefined
    if (run && event === 'SessionStart' && this.program.isId(session) && session !== (run.switchedTo ?? run.settled ?? run.id)) await this.moveTo(run, session).catch(() => {})
    if (run?.switchedTo || (run?.settled && run.settled !== session)) return null
    const addressed = event === 'PreInvocation' ? this.addressPrompt(session, token, prompt) : null
    const notes = await context(
      { event, session, token },
      {
        program: this.program,
        ...this.hookHistory(),
        host: async (asked) => {
          const answer = await (this.options.place ?? hostPlace)(asked)
          if (answer?.messages && token) this.received(token, answer.messages)
          return answer
        },
        keepGuards: (one, guards) => this.keepGuards(one, guards),
      },
    )
    if (run?.switchedTo) return null
    return addressed ? answerOf([notes?.injectSteps[0].systemMessage.systemMessage, addressed].filter(Boolean).join('\n')) : notes
  }

  /**
   * Where a token's guards are kept on disk: in this user's folder for session folders, by token — not
   * in the session's own folder, which goes with the session, while the token lives on in a resume.
   */
  keptGuardsFile(token: string): string {
    return join(configDirOf(this.options.configBase), 'guards', `${token}.json`)
  }

  /**
   * A session's own shell hook (`POST /api/guard`, see `guard.sh` and `guard` in context.ts): what
   * becomes of one command under the guards of the modules placed on its kehikko (the kit's `guard`).
   * Null: run it as written — and so on any error.
   */
  async guard(session: string, token: string | null, input: unknown, direct: boolean, posting?: PostingAsked): Promise<ToolAnswer | typeof CLEAR | null | 'unknown'> {
    // A cached queue rewrite can embed the launch token in a shell command.
    const refused = { decision: 'deny', reason: 'Open this conversation in its own terminal to use guarded tools.' } as const
    if (token && this.switchedToken(token)) return refused
    const said = await this.guards.guard(session, token, input, direct, posting)
    if (token && this.switchedToken(token)) return refused
    /* Asked before a guarded tool runs. A refused one is over already; `unknown` is asked again. */
    if (said !== 'unknown') this.called(token, said && 'decision' in said && said.decision === 'deny' ? 'post' : 'pre')
    return said
  }

  /** Where what the conversation behind a token was last told is kept: beside its kit while it runs. */
  toldFileOf(token: string): string {
    return join(this.kitOf(token) ?? join(this.options.configBase ?? tmpdir(), 'kehikot-antigravity-told'), 'kehikot', 'told.json')
  }

  /** What a conversation of this project was last told, for the page's "What this conversation was told" (the kit's `toldFor`). */
  toldFor(projectPath: string | null, session: string): Said | null {
    if (this.find(session)?.switchedTo) return null
    return this.tokens.toldFor(projectPath, session)
  }

  protected async start(projectPath: string, id: string, asked: Extract<Opening, { what: 'session' }>, brief?: string, asks: { prepare?: boolean; task?: boolean; placeless?: boolean } = {}): Promise<Run | Refusal> {
    const launch = (reservedToken?: string) => this.launchSession(projectPath, id, reservedToken, asked, brief, asks)
    if (asks.placeless) return launch()
    return this.launches.start(projectPath, placeKey(asked.place), id, asked.session, Boolean(asks.task), launch, {
      runs: this.runs, refused: CLOSED.refused, freshToken, read: readPlaces, change: changeAttachment,
    })
  }

  private async launchSession(projectPath: string, id: string, reservedToken: string | undefined, asked: Extract<Opening, { what: 'session' }>, brief?: string, asks: { prepare?: boolean; task?: boolean; placeless?: boolean } = {}): Promise<Run | Refusal> {
    const launch = await foregroundLaunch(projectPath, id, asked, {
      program: this.program, runs: this, closed: CLOSED, checkFolder,
      prepare: asks.prepare, readsOnly, readOnlyIds: this.readOnlyIds,
      missingMode: "it has no plan mode or no --sandbox",
      log: line => this.log(`antigravity: ${line}`),
    })
    if ('code' in launch) return launch
    const { file, settled, where, copyOf, unchecked, able, prepare } = launch
    /* A conversation Kehikot started for a space runs in the person's mode for those, at every start and resume; never
       one the person opened, and never one that only reads (`readOnly` wins). */
    const task = asks.task === true || startedForSpace(projectPath, settled)
    const permits = task && !prepare ? this.spaceRunFlags(projectPath, able) : []
    /* Asked to report only when this copy runs per-run hooks and there is somewhere to report to.
       Otherwise the session has no state, and everything else is as it was. */
    const port = this.port()
    const tells = port !== null && able.tells
    const secret = tells ? randomBytes(24).toString('hex') : null
    /* The conversation's place, on every Kehikot door it is given (see `doorConfig.ts`). A copy
       that cannot take `-c` — or no host answering — starts with the person's own config. */
    const projectId = asked.projectId ?? projectIdAt(projectPath)
    const { token, doors, present, everywhere, kehikkoSkills } = await this.launchDoors(
      able.configures, projectPath, projectId, settled, reservedToken, asked.place, asks.placeless,
      { tokenFor, freshToken, hostPlace, hostDoors, withOwnDoor, options: this.options, separateSkills: true, },
    )
    /* Its folder: the skills of every module on the kehikko, its doors, its hooks and its status
       line, for this one process, removed with it (skills.ts). Only for a copy that takes a folder
       for one process (`--add-dir`): that is how the session is given any of it. */
    const kit = able.plugins ? await sessionKit(doors, { base: this.options.configBase, fetch: this.options.fetch, log: this.log, token, present, everywhere, kehikkoSkills, unguarded: unguardedHook(await this.workQueue.fresh()) }).catch((error: unknown) => {
      this.log(`antigravity: the session's folder could not be written — ${error instanceof Error ? error.message : String(error)}`)
      return null
    }) : null
    const hooks: HookGroup[] = tells
      ? TELLS.map((one) => ({ event: one.event, ...(one.matcher ? { matcher: one.matcher } : {}), commands: [{ command: tellLine(one.says), timeout: 5 }] }))
      : []
    if (tells && kit && token) {
      for (const event of ['SessionStart', 'PreInvocation'] as const) {
        const group = hooks.find((one) => one.event === event && !one.matcher)
        const command = { command: `/bin/sh ${quoted(contextScriptIn(kit.dir))} ${event}`, timeout: 10 }
        if (group) group.commands.push(command)
        else hooks.push({ event, commands: [command] })
      }
      /* Every shell command held to the guards of the modules placed on its kehikko, and every
         subagent's brief opened with what a subagent is told there (protocol 2.61.0, `guard.sh`). */
      hooks.push({ event: 'PreToolUse', matcher: GUARD_MATCHER, commands: [{ command: `/bin/sh ${quoted(guardScriptIn(kit.dir))} PreToolUse`, timeout: GUARD_TIMEOUT }] })
    }
    let settingsFile: string | null = null
    if (kit) {
      try {
        writeHooks(kit.dir, hooks)
        /* The status line reports the session's context and which conversation it is on: given only
           to a copy that takes settings for one process, and only when there is somewhere to report. */
        if (tells && able.settings) settingsFile = writeSettings(kit.dir)
      } catch (error) {
        this.log(`antigravity: the session's hooks could not be written — ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    /* The one sentence this module sends a conversation, once, to one a restart cut off mid-turn
       (`recover`), when the person's setting says so. */
    const settings = readSettings(projectPath)
    const line = openedTurn(projectPath, settled, readPlaces, markSession, () => this.now(),
      () => settings.resumeCutOff ? resumeLine(restartOf()) : undefined)
    /* The folders beside the project the person gave this project's sessions (settings.ts): read as the project is, without asking file by file. */
    const folders = extraFolders(settings.folders, projectPath)
    const refused = readRefusedFolders(projectPath)
    const args = [
      ...(settled ? this.program.resume(settled, undefined, line) : this.program.fresh(id, undefined, brief)),
      /* Its own folder as a workspace root: its hooks, doors and skills; and its status line, for this one process. */
      ...(kit ? this.program.kitArgs(kit.dir, settingsFile) : []),
      ...folderFlags(folders),
      /* The project's own choices of model, effort and mode (settings.ts); nothing about the sandbox. A run for a space
         given the person's mode for those has that one `--mode` in place of the project's. */
      ...sessionFlags(settings, permits.length === 0),
      ...permits,
      /* Protocol 2.126.0: held to reading, last, so the project's own mode cannot widen it. */
      ...(prepare && this.program.readOnly ? this.program.readOnly() : []),
    ]
    const terminal = await this.localSpawn(file, args, asked, where.cwd, projectPath, this.program.name, kit?.dir ?? null,
      () => this.sessionEnvironment(this.program.environment(), where.env, secret, port, id))
    if ('code' in terminal) return terminal
    const run: Run = {
      ...this.localSession(terminal, {
        id, settled, projectPath, projectId, where, place: asked.place,
        secret, copyOf, unchecked, token, doors, folders, refused, plugin: kit?.dir ?? null,
      }),
      statusTaken: 0,
      ...(!settled && brief ? { briefed: true as const } : {}),
      ...(prepare ? { prepare: true as const } : {}),
      ...(task ? { task: true as const } : {}),
      ...(asks.placeless && !settled ? { placeless: true as const } : {}),
    }
    return this.announce(run, asked.place, {
      refusedLine, uncheckedLine: why => uncheckedLine(this.program.name, why),
      file, tells, skills: kit?.skills.length, line, brief, folders,
    })
  }

  protected follow(run: Run): void {
    /* What is kept of an OSC 7501 report a chunk ended in the middle of. */
    let carry = ''
    this.lifecycle.follow(run, undefined, chunk => {
      /* The CLI's own state, over OSC 7501 (program.ts, `oscEvents`): read off the output, and only
         from a session's own pty — nothing anybody can send from outside. */
      if (run.what === 'session') {
        const read = oscEvents(chunk, carry)
        carry = read.carry
        for (const event of read.events) {
          /* Where it is, as the CLI writes it when it changes — `idle` at its prompt before any turn too. */
          const where = OSC_WHERE[event]
          if (where) this.statusAt(run, where, 0)
          this.said(run, event, null)
        }
      }
    })
  }

  /** Ask the program whether this session exists yet, and what it is called; record what it says. */
  async settle(run: Run): Promise<void> {
    if (!(await this.establish(run)) || !run.settled) return
    const session = run.settled
    const known = (await this.program.sessions(run.projectPath, [session])).find((one) => one.id === session)
    if (run.switchedTo || run.settled !== session) return
    const label = known?.label ?? ''
    if (run.place) {
      /* Started here: it belongs here from its first moment, with its token. */
      if (this.taskIds.has(run.id)) this.taskIds.add(run.settled)
      /* A task started with no place, now or before a restart, is only listed where it opens (Jalez/kehikko#827). */
      const record = readPlaces(run.projectPath)
      const written = born(run.projectPath, run.place, run.settled, run.token, { handle: run.id, label, lastActive: known?.lastActive, ...(run.step ? { step: run.step } : {}), ...(run.prepare ? { prepare: true } : {}), ...(run.task ? { task: true } : {}), ...(run.placeless || (record.ok && isPlaceless(record.value, run.settled)) ? { placeless: true } : {}), folder: run.folder ?? null })
      this.recordedStart(run, written)
    } else {
      note(run.projectPath, run.settled, { label, lastActive: known?.lastActive })
    }
    /* Asked before the record held it. */
    this.finishRecord(run, label)
    const { title } = run
    delete run.title
    if (title !== undefined) this.entitle(run, run.settled, title)
  }

  /** A task's conversation named: its title is its label, until Antigravity gives it one of its own, and the pages are told. */
  private entitle(run: Run, session: string, title: string): void {
    const said = title.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, LABEL_CHARS)
    if (said) {
      markSession(run.projectPath, session, (entry) => {
        if (entry.label) return false
        entry.label = said
        return true
      })
      if (!run.label) {
        run.label = said
        for (const viewer of run.viewers) viewer.say({ label: said, session })
      }
    }
    this.told(run.projectPath)
  }

  /**
   * The program in a session reported something (see "Told, not read").
   *
   * `session` is the id the pty was started on and `secret` what the report
   * carried. False for anything that is not a running session's own report;
   * the caller answers every such thing the same way, so that what is running
   * cannot be learned by asking.
   */
  heard(session: string, secret: string | null, event: string, thread: string | null = null, _agent: { id: string; type: string | null } | null = null, payload?: unknown): boolean {
    const run = this.runs.get(session)
    if (!run || run.what !== 'session' || run.ended || !run.secret || !sameTicket(secret, run.secret)) return false
    if (run.token && event === 'PostToolUse') this.calls.note(run.token, 'post')
    if (run.token && event === 'Stop') this.calls.turnOver(run.token)
    /* Its question tool (`AskUser`): what it asks, in its own words (`waitingOf`). A permission prompt comes over OSC
       7501, which names no tool: that item says it can't tell what it waits for. */
    if (event === 'AskUser') run.waiting = waitingOf(payload)
    if (this.program.signal(event) === 'working' || this.program.signal(event) === 'finished') run.hooked = true
    this.said(run, event, thread)
    return true
  }

  /**
   * One thing a session said, from its hooks (`heard`), its OSC 7501 reports (`follow`) or its status
   * line (`statused`). `thread` is the conversation it said it is on, when it said.
   */
  private said(run: Run, event: string, thread: string | null): void {
    if (run.settled && thread && this.program.isId(thread) && thread !== (run.switchedTo ?? run.settled)) {
      void this.moveTo(run, thread).catch(() => {})
    }
    if (run.switchedTo) return
    const state = this.program.signal(event)
    /* A new turn: working after a turn ended (or before any). What the last turn was tagged with,
       or was about to be, is over. Not on every model call: the CLI calls the model many times in
       one turn, and `PreInvocation` runs before each. */
    if (state === 'working' && (run.state === 'finished' || run.state === null)) {
      this.promptBegan(run)
    }
    /* The turn ended (its `Stop` hook or OSC 7501 `done`, whichever comes first): how, by THE RULE
       (protocol 2.55.0) — what its agent declared, or else a stall. The CLI reports no background
       tasks and no scheduled wake-ups, and no refused action, so nothing else can make it a pause or
       an ask. The other of the two reports, arriving after, is the same turn's end and changes nothing. */
    if (state === 'finished' && (run.state !== 'finished' || run.told)) {
      const told = run.told && (TURN_KINDS as readonly string[]).includes(run.told.event) ? { kind: run.told.event as TurnKind, label: run.told.label, choices: run.told.choices } : null
      run.turnEnd = turnEnd({ told, waking: run.background, folder: run.cwd || run.projectPath })
      if (run.turnEnd.event === DECISION_EVENT) this.questions.askDecision(run, run.turnEnd)
      run.told = null
      run.reminder.ended(this.now(), run.turnEnd.event === STALLED_EVENT)
      this.recordTurn(run, run.turnEnd)
    }
    /* Which conversation the hook was in: a new one's id, which the CLI chose (`learnSession`), or
       another one in the same process (`/resume` typed in it, a new one). */
    if (thread && this.program.isId(thread)) {
      vouch(thread)
      if (!run.settled) {
        learnSession(run.id, thread)
        void this.settle(run).catch(() => {})
      }
    }
    if (state) this.become(run, state)
  }

  /**
   * A session's status line said how full its context is and which conversation it is on
   * (status.sh, `readStatus`). Kept for the meter; its conversation is learned only once a turn has
   * run in this process — a status line draws from the start, and a conversation nobody said
   * anything in is not filed — and a permission prompt on screen is "needs you", like OSC 7501's
   * `blocked`. False for anything that is not a running session's own report.
   */
  statused(session: string, secret: string | null, query: { get(name: string): string | null }): boolean {
    const run = this.runs.get(session)
    if (!run || run.what !== 'session' || run.ended || !run.secret || !sameTicket(secret, run.secret)) return false
    const status = readStatus(query, this.now())
    if (!status) return true
    this.statuses.delete(status.thread)
    this.statuses.set(status.thread, status)
    while (this.statuses.size > 512) this.statuses.delete(this.statuses.keys().next().value!)
    /* Where it is, as its status line draws it: a sighting, which may still show the prompt as a turn begins. */
    const where: ActiveStatus | null = status.asking ? 'waiting' : status.state === 'idle' ? 'idle' : status.state ? 'busy' : null
    if (where) this.statusAt(run, where, TAKEN_AFTER)
    const turned = run.turned || run.state !== null || ['working', 'tool_use', 'reviewing'].includes(status.state)
    if (turned) {
      if (status.title && learnTitle(status.thread, status.title) && run.settled === status.thread && !run.label) {
        run.label = status.title
        const written = markSession(run.projectPath, status.thread, (entry) => {
          if (entry.label === status.title) return false
          entry.label = status.title
          return true
        })
        if (!written.ok) this.log(`antigravity: ${written.error}`)
        for (const viewer of run.viewers) viewer.say({ exists: true, session: status.thread, label: run.label })
        this.changed()
      }
      this.said(run, status.asking ? 'Confirm' : '', status.thread)
    }
    void this.meter(run)
    return true
  }

  /**
   * Whether an Inbox line asking the person to look at a conversation — it needs them, its turn or
   * its background work was cut off, or it was resumed after a restart — is one they have been in
   * since (`engagedAfter`): then it is withdrawn here, whichever process runs the conversation; the
   * host never closes it on its own. Going to work counts where the record is kept (`readCutOffs`).
   */
  protected outlived(row: ActivityRow): boolean {
    if (row.id.includes(':decision:')) return false
    const session = row.id.startsWith('cut-off:') ? row.id.slice(8) : row.id.startsWith('resumed:') ? row.id.slice(8) : row.state === 'attention' && !row.id.includes(':') ? row.id : null
    return session !== null && this.engagedAfter(row.project, session, row.since, false, false)
  }

  /**
   * Run the vendor's installer, in a pty the person is watching.
   *
   * Reached only from a press in the page — there is no other caller, and
   * nothing at server start, in the MCP door or in a project can get here. It
   * is refused outright while a usable copy is installed, so the socket is
   * not a way to run the installer again at will. The command is said on the
   * first line, exactly as it is run, before any of its output.
   */
  protected readonly lifecycle = this.localTerminal(home,
    () => this.program.installEnvironment(this.program.environment()),
    initial => ({ ...initial, reminder: turnReminder(), statusTaken: 0 }),
  )

}

/* ------------------------------------------------------------------------ *
 * The one set of runs this process has, and the socket in front of it
 * ------------------------------------------------------------------------ */

/**
 * This process's runs, found again by whoever asks.
 *
 * On `globalThis` rather than at module scope, because Vite restarts its dev
 * server IN PROCESS when the config or anything it imports changes, and the
 * restarted server imports this file afresh. A registry at module scope would
 * be a second, empty one, with the first one's sessions still running and
 * nothing left that could find or end them.
 */
/**
 * The projects this module keeps its folder in, asked of the host at start and on a slow clock
 * (`projects.mine`, protocol 2.76.0), each taken in as if a page framed in it had asked (`know`).
 * Without it, after a restart, the asleep conversations of a project nobody has opened since are not
 * listed for delivery, so a message to one waits until the person opens that project. A host too
 * old to answer, or one that does not grant `agents:message`, is asked no more: a project is then
 * known when it is opened, as before.
 */
export const keptProjects = projectWatcher(ID, projectRoot)

/**
 * This module's message delivery loop (protocol `messageDelivery`): what it types into a session, and
 * that a working session is not typed into (`queues: false`, Jalez/kehikko#1066). The protocol's loop does not poll the host (2.103.0):
 * it asks when the host knocks (`agent.delivery`), when a session is first listed, and every few minutes as a
 * safety. `sessions` is the runs' own list; the conformance test hands it one session to watch the loop idle.
 */
export function deliveryOf(runs: Runs, log: (line: string) => void = () => {}, sessions: () => DeliverySession[] = () => runs.deliverySessions(), ask: typeof askHost = askHost) {
  /* What the protocol's delivery keeps of a peek (2.163.0, `messages.peek`: every session due in one question), except for a conversation listed only for its question (`answersOnly`): what wakes
     that one is a word to it alone — the person's, or another conversation's once per question (#694, `answersQuestion`);
     never a module's notice. */
  const filter = questionFilter(runs)
  return messageDelivery({ module: 'kehikot.antigravity', queues: false, sessions, filter, asker: ask, type: (key, text, messages) => runs.deliver(key, text, messages), resume: (key, text, messages) => runs.resumeFor(key, text, messages), log })
}

export const { theRuns, headless, serveSessions, sessionSockets } = localServer<Run, Opening, Runs>(ID, opening, {
  Runs, askedProviders, deliveryOf, keptProjects, sweepKits,
  load: () => import('./pty.ts'),
  libraries: () => Promise.all([import('@xterm/headless'), import('@xterm/addon-serialize')]),
})

/** The least a server has to be for this to attach to it (Vite's may be HTTP/2, which is not `http.Server`). */
export interface Upgradable extends UpgradeServer<IncomingMessage, Duplex, Buffer> {}

/** The path the socket answers on. */
export { SOCKET } from 'kehikot-agent-kit/serve/session-server'
