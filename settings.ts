import { AGENT_DEFAULTS, agentSettingFields, agentSettingIssue, agentSettingsOf, type AgentSettings } from 'kehikot-agent-kit/serve/settings'
import { KEHIKOT_DIR, settingsDeclarationSchema, type SettingField } from 'kehikot-module-protocol'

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
 *
 * The common ones — resume, the model, other folders, the protocol's three — are the agent kit's
 * (`agentSettingFields`), in the one order every agent module uses; the effort and the mode are
 * Antigravity's own, after the model.
 */

export const SETTINGS_FILE = `${KEHIKOT_DIR}/antigravity/settings.json`

/** The reasoning efforts `agy --effort` takes (1.4.12's `--help`), and none: the CLI's own default. */
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
/** The modes `agy --mode` takes that never approve a command by themselves (`auto` does, so it is not offered). */
const MODES = ['accept-edits', 'plan'] as const

export const SETTINGS: SettingField[] = agentSettingFields(
  {
    resume: 'A conversation a restart stopped mid-turn is told what happened when you open it again, and carries on. Off: it waits for you.',
    model: 'as `agy models` names it. Empty: what your Antigravity settings say.',
    folders:
      'Folders outside this project that sessions here may read without asking file by file, one absolute path a line. Edits and commands there still ask as the mode says. Applies when a session starts or restarts.',
  },
  settingsDeclarationSchema.parse([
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
  ]),
)

/** A project's settings for this module: the agent kit's shape, and Antigravity's effort and mode. */
export interface Settings extends AgentSettings {
  effort: string
  mode: string
}

export const DEFAULTS: Settings = { resumeCutOff: AGENT_DEFAULTS.resumeCutOff, model: AGENT_DEFAULTS.model, effort: 'default', mode: 'default', folders: [], wakeOnMessages: AGENT_DEFAULTS.wakeOnMessages, actOnMessages: AGENT_DEFAULTS.actOnMessages, remindTurnEnd: AGENT_DEFAULTS.remindTurnEnd }

/** A model name as the CLI takes one: no quotes, nothing that is not a model's name ("Gemini 3.8 Flash (High)" has spaces and brackets). */
const MODEL = /^[A-Za-z0-9][A-Za-z0-9 ._:/()-]{0,79}$/

/**
 * Why `value` cannot be setting `key`, or null: the kit's one check, the folders by `foldersIssue`. Antigravity's
 * model names have spaces and brackets, which the kit's 0.3.0 model rule does not take yet; until it does, a
 * model is held to this module's rule (one name as `agy models` lists it).
 */
export function settingIssue(key: string, value: unknown): string | null {
  if (key === 'model' && typeof value === 'string') return value === '' || MODEL.test(value) ? null : 'A model is one name, as `agy models` lists it.'
  return agentSettingIssue(SETTINGS, key, value, foldersIssue)
}

/** Settings off a file, each value the default where the file says nothing it could be; folders by spelling only. */
export function settingsOf(raw: unknown): Settings {
  const out = agentSettingsOf(raw, SETTINGS, foldersOf, DEFAULTS)
  const said = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  if (typeof said.model === 'string' && settingIssue('model', said.model) === null) out.model = said.model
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
