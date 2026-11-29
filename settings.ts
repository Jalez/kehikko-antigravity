import { ACT_ON_MESSAGES_SETTING, KEHIKOT_DIR, REMIND_TURN_SETTING, WAKE_ON_MESSAGES_SETTING, settingValueIssue, settingsDeclarationSchema, type SettingField } from 'kehikot-module-protocol'

import { foldersIssue, foldersOf } from './folders.ts'

/**
 * Antigravity's settings as a host shows them (protocol 2.15.0, `declares.settings`), kept in the
 * project's `.kehikot/antigravity/settings.json` — the same file the page's toggle writes, in the
 * same format. Pure; the door is in `doors.ts`, the arguments a setting becomes are `sessionFlags`.
 *
 * Each is the person's (`personOnly`): an agent is refused. Resuming a conversation a restart cut
 * off sends a sentence on the person's account; the model and its effort change what a session
 * costs; the mode is how often the CLI asks before it acts.
 *
 * What is NOT a setting here, on purpose: the sandbox, `--dangerously-skip-permissions` and the
 * `auto` mode (which approves commands by itself). A session opened here has the sandbox and
 * permissions the same `agy` would have in a terminal in that folder, and nothing on this page or
 * this door can widen them beyond the mode the person picks here, which the CLI also offers with
 * Shift+Tab.
 *
 * "Other folders sessions may work in" (`folders`) is the one that reaches past the project: each
 * folder becomes one more `--add-dir`, so a session reads there as it reads in its project, without
 * asking file by file (the CLI's permissions page: workspace files are allowed, files outside it
 * ask). It is the person's own list, checked folder by folder (folders.ts, `folderIssue`): an existing
 * directory, never `/`, the home folder or a folder holding it, a system folder, or where the
 * person's agents and shell keep their accounts and keys. Writes and commands there still ask as the mode says.
 */

export const SETTINGS_FILE = `${KEHIKOT_DIR}/antigravity/settings.json`

/** The reasoning efforts `agy --effort` takes (1.4.12's `--help`), and none: the CLI's own default. */
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
/** The modes `agy --mode` takes that never approve a command by themselves (`auto` does, so it is not offered). */
const MODES = ['accept-edits', 'plan'] as const

export const SETTINGS: SettingField[] = settingsDeclarationSchema.parse([
  {
    key: 'resumeCutOff',
    label: 'Resume conversations cut off by a restart',
    description: 'A conversation a restart stopped mid-turn is told what happened when you open it again, and carries on. Off: it waits for you.',
    type: 'boolean',
    default: true,
    personOnly: true,
  },
  {
    key: 'model',
    label: 'Model for new sessions',
    description: 'The model a session started or resumed here asks for, as `agy models` names it. Empty: what your Antigravity settings say.',
    type: 'string',
    default: '',
    personOnly: true,
  },
  {
    key: 'effort',
    label: 'Reasoning effort',
    description: 'How hard the model thinks before it answers, for sessions started or resumed here. Your Antigravity settings decide when this is left at its default.',
    type: 'choice',
    choices: [{ value: 'default', label: 'Antigravity settings' }, ...EFFORTS.map((one) => ({ value: one, label: one }))],
    default: 'default',
    personOnly: true,
  },
  {
    key: 'mode',
    label: 'Agent mode',
    description: 'Accept edits: file edits go through without asking, commands still ask. Plan: it researches and plans without making changes. Auto mode is never set from here.',
    type: 'choice',
    choices: [
      { value: 'default', label: 'Antigravity settings' },
      { value: 'accept-edits', label: 'Accept edits' },
      { value: 'plan', label: 'Plan' },
    ],
    default: 'default',
    personOnly: true,
  },
  {
    key: 'folders',
    label: 'Other folders sessions may work in',
    description:
      'Folders outside this project that sessions here may read without asking file by file, one absolute path a line. Edits and commands there still ask as the mode says. Applies when a session starts or restarts.',
    type: 'list',
    default: [],
    personOnly: true,
  },
  /* (protocol 2.43.0) The protocol's own two, the same in every agent module: a message wakes an idle session, and may be acted on. */
  WAKE_ON_MESSAGES_SETTING,
  ACT_ON_MESSAGES_SETTING,
  /* (protocol 2.56.0) A turn that ended without saying how is reminded once, typed in when idle (`remindStalls` in live.ts). */
  REMIND_TURN_SETTING,
])

/** A project's settings for this module. */
export interface Settings {
  resumeCutOff: boolean
  model: string
  effort: string
  mode: string
  /** Absolute folders beside the project that its sessions are given as workspace folders (`--add-dir`). */
  folders: string[]
  /** Type one line into an idle session's prompt when a message comes for it (protocol 2.43.0). */
  wakeOnMessages: boolean
  /** Sessions here may act on requests from other agent sessions in the project (protocol 2.43.0). */
  actOnMessages: boolean
  /** Type one fixed reminder into an idle session whose turn ended without saying how (protocol 2.56.0). */
  remindTurnEnd: boolean
}

export const DEFAULTS: Settings = { resumeCutOff: true, model: '', effort: 'default', mode: 'default', folders: [], wakeOnMessages: true, actOnMessages: true, remindTurnEnd: true }

/** A model name as the CLI takes one: no quotes, nothing that is not a model's name ("Gemini 3.8 Flash (High)" has spaces and brackets). */
const MODEL = /^[A-Za-z0-9][A-Za-z0-9 ._:/()-]{0,79}$/

/** Why `value` cannot be setting `key`, or null. Beyond the protocol's type check: a model is one name. */
export function settingIssue(key: string, value: unknown): string | null {
  const field = SETTINGS.find((one) => one.key === key)
  if (!field) return `Antigravity has no setting called "${key.slice(0, 64)}".`
  const wrong = settingValueIssue(field, value)
  if (wrong) return `${field.label}: ${wrong}.`
  if (key === 'model' && value !== '' && !MODEL.test(String(value))) return 'A model is one name, as `agy models` lists it.'
  if (key === 'folders') {
    const issue = foldersIssue(value)
    if (issue) return issue
  }
  return null
}

/** Settings off a file, each value the default where the file says nothing it could be. */
export function settingsOf(raw: unknown): Settings {
  const said = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const out = { ...DEFAULTS }
  for (const key of Object.keys(DEFAULTS) as (keyof Settings)[]) {
    if (key === 'folders') continue
    if (Object.hasOwn(said, key) && settingIssue(key, said[key]) === null) (out as Record<string, unknown>)[key] = said[key]
  }
  out.folders = foldersOf(said.folders)
  return out
}

/**
 * The arguments a project's settings give a session started or resumed here: `--model`, `--effort`
 * and `--mode`, each for that one session (`agy --help`: "for the current CLI session"). Nothing for
 * a setting left at its default — the person's own Antigravity settings then decide, as in any
 * terminal.
 */
export function sessionFlags(settings: Settings): string[] {
  const out: string[] = []
  if (settings.model && MODEL.test(settings.model)) out.push('--model', settings.model)
  if ((EFFORTS as readonly string[]).includes(settings.effort)) out.push('--effort', settings.effort)
  if ((MODES as readonly string[]).includes(settings.mode)) out.push('--mode', settings.mode)
  return out
}
