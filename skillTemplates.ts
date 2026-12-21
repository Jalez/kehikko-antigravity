import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { skillPath, skillTextIssue, type ModuleSkill } from 'kehikot-module-protocol'
import { askedHosts, launchSecretFile, originFor, preferred } from 'kehikot-module-protocol/serve'
import { PREFERRED_PORT } from './manifest.ts'

/**
 * The skills, doors and hooks an Antigravity session started here is given: all of it in one
 * folder of its own, for that one process.
 *
 * ## How the CLI finds them, as documented
 *
 * The CLI's workspace is the folder it starts in "plus any folder added with `--add-dir`", and at
 * each workspace folder it reads `AGENTS.md`, `GEMINI.md` and `.agents/` (the docs' "Customization
 * discovery"): `.agents/skills/<name>/SKILL.md`, `.agents/hooks.json`, `.agents/mcp_config.json`.
 * So a session's folder — new for each session, 0700, in this user's temporary folder — is given as
 * `--add-dir`, and holds:
 *
 *     .agents/skills/<name>/SKILL.md     the session's skills, each a `/name` slash command
 *     .agents/hooks.json                 its hooks: tell.sh, context.sh and guard.sh (`writeHooks`)
 *     .agents/mcp_config.json            its Kehikot doors, each carrying its place token
 *     context.sh, guard.sh, status.sh    what the hooks and the status line run
 *     kehikot/token, stable, origin, registration, skills.json, settings.json    what they read
 *
 * Nothing is installed where the person's other conversations would see it, and nothing in
 * `~/.gemini` is written. The folder is removed when the session ends (`removeKit`). A skill folder
 * the CLI ranks above a workspace's (`~/.gemini/antigravity-cli/skills/<name>`,
 * `~/.gemini/skills/<name>`) wins over Kehikot's: the session is told so (`taken`).
 *
 * ## Which skills
 *
 * This module's own (`kehikot-here`), every skill of every module on the session's kehikko (those
 * whose door the host gave it), read at that module's origin, and the skills the host keeps for
 * every conversation (`everywhere`, protocol 2.23.0: Kehikot's own `kehikot-module` and every
 * module's, when the person's Settings say "Install every module's skills"). A kehikko-bound skill
 * (protocol 2.12.0, `needs`) only when every need is met by a module on the kehikko — judged on
 * their manifests (protocol 2.21.0). First of all, the skills the person wrote for the session's
 * kehikko (protocol 2.53.0, handed with its doors): written as the host built them, and a name they
 * chose is theirs. One added after the session started is not in its folder; its notes say to read
 * it with the host's `kehikko_skills` tool (context.ts passes `holds`).
 *
 * ## Written for Claude Code, given to Antigravity
 *
 * The modules' skills are written for Claude Code, which fills some things in when a skill loads
 * that the Antigravity CLI does not (`forAntigravity`): `${CLAUDE_SESSION_ID}` becomes
 * `$ANTIGRAVITY_CONVERSATION_ID` (the variable the CLI exports to what it runs; found in the CLI,
 * not measured with an account); a `` !`command` `` line, which Claude Code runs before the model
 * reads the skill, becomes an instruction to run that command first; `$ARGUMENTS` is said to be what
 * the person typed after the skill's name; Claude Code's own front matter (`allowed-tools`,
 * `argument-hint`, …) goes, and `disable-model-invocation: true` becomes a line saying only the
 * person runs it. A skill is a `/name` slash command in the CLI, as in Claude Code.
 */

/** This module's own skill templates: `plugin/skills/<name>/SKILL.md`, with the origin filled in. */
export const PLUGIN_DIR = join(import.meta.dirname, 'plugin')

export const ORIGIN_SLOT = '{{origin}}'
/**
 * Where the host's launch key file goes (protocol 2.152.0, `launchSecretFile`): `/kehikot-here`'s curl
 * reads the key from it into its `Authorization` header (`--variable`/`--expand-header`), so a
 * conversation Kehikot did not start can still reach this module's doors, and the key is never in the
 * skill, in argv, or printed. The file is the host's, 0600; nothing here reads or copies it.
 */
export const LAUNCH_KEY_SLOT = '{{launchKey}}'

/** The launch key file of the host this module answers to: the one that started it, else the first it would ask. */
export function launchKeyFile(env: Record<string, string | undefined> = process.env): string {
  const file = launchSecretFile(askedHosts(env)[0], env)
  /* The path sits in single quotes in the skill: one that holds a quote is left out (curl then says it cannot read it). */
  return file && !file.includes("'") ? file : ''
}
export const VERSION_SLOT = '{{version}}'

interface Offered {
  name: string
  summary: string
}

const OFFERED: readonly Offered[] = [
  {
    name: 'kehikot-here',
    summary: 'Type /kehikot-here in an Antigravity CLI conversation to assign that conversation to the kehikko on screen in Kehikot.',
  },
]

const LOOPBACK_ORIGIN = /^http:\/\/127\.0\.0\.1:\d{1,5}$/

export let served = originFor(preferred(PREFERRED_PORT))

/** Say the origin this process is really on (`http://127.0.0.1:<port>`). Refuses anything else. */
export function serveFrom(origin: string): void {
  if (!LOOPBACK_ORIGIN.test(origin)) throw new Error(`not a loopback origin: ${JSON.stringify(origin)}`)
  served = origin
}

export const servedOrigin = (): string => served

export function skillTemplate(name: string): string | null {
  if (!OFFERED.some((one) => one.name === name)) return null
  return readFileSync(join(PLUGIN_DIR, 'skills', name, 'SKILL.md'), 'utf8')
}

/** What a skill the person wrote for the session's kehikko is listed as offered by (`Listed`). */
export const KEHIKKO_MODULE = 'kehikko-skill'
export const KEHIKKO_BY = 'this kehikko'

const sha12 = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 12)

export function fill(template: string, origin: string, launchKey: string = launchKeyFile()): { text: string; version: string } {
  const placed = template.replaceAll(ORIGIN_SLOT, origin).replaceAll(LAUNCH_KEY_SLOT, launchKey)
  const version = sha12(placed)
  return { text: placed.replaceAll(VERSION_SLOT, version), version }
}

export function skillText(name: string, origin = served): string | null {
  const template = skillTemplate(name)
  return template === null ? null : fill(template, origin).text
}

/**
 * This module's skills, with their versions: the manifest's `declares.skills` (doors.ts). Written
 * for the Antigravity CLI, and the manifest says this module installs them itself
 * (`installsSkills`, protocol 2.23.0), so a host shows them and installs none of them for Claude
 * Code. A session started here is given them in its own folder.
 */
export function skillDeclarations(origin = served): ModuleSkill[] {
  return OFFERED.map((one) => ({ name: one.name, summary: one.summary, version: fill(skillTemplate(one.name)!, origin).version }))
}

export function skillAt(path: string): { name: string; text: string } | null {
  for (const one of OFFERED) {
    if (skillPath(one.name) !== path) continue
    const text = skillText(one.name)
    if (text === null || skillTextIssue(text, one.name)) return null
    return { name: one.name, text }
  }
  return null
}

export const isSkillPath = (path: string): boolean => OFFERED.some((one) => skillPath(one.name) === path)

/* ------------------------------------------------------------------------ *
 * A Claude Code skill, said for the Antigravity CLI
 * ------------------------------------------------------------------------ */

/** What a skill is, once it is the CLI's: its text, and what its list entry says. */
export interface AgySkill {
  name: string
  description: string
  /** False when the skill is only for the person to run (`disable-model-invocation: true`). */
  implicit: boolean
  text: string
}

const FRONT = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/

/** The front matter's simple `key: value` lines; a quoted value is unquoted. */
function frontOf(text: string): { fields: Map<string, string>; body: string } {
  const match = FRONT.exec(text)
  const fields = new Map<string, string>()
  if (!match) return { fields, body: text }
  for (const raw of match[1]!.split(/\r?\n/)) {
    const said = /^([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(.*)$/.exec(raw)
    if (!said) continue
    let value = said[2]!.trim()
    if (value.startsWith('"') && value.endsWith('"') && value.length > 1) {
      try {
        value = JSON.parse(value) as string
      } catch {
        value = value.slice(1, -1)
      }
    } else if (value.startsWith("'") && value.endsWith("'") && value.length > 1) value = value.slice(1, -1).replaceAll("''", "'")
    fields.set(said[1]!.toLowerCase(), value)
  }
  return { fields, body: text.slice(match[0].length) }
}

/** A YAML double-quoted scalar: the CLI's loader refuses an unquoted description that holds a colon. */
const yamlString = (text: string): string => JSON.stringify(text.replace(/[\r\n]+/g, ' '))

const LOADED_COMMAND = /^!`([^`]+)`\s*$/gm

/**
 * A skill written for Claude Code, as the Antigravity CLI is given it (see "Written for Claude
 * Code, given to Antigravity" above). Pure. A text that has none of Claude Code's own syntax is the
 * same text with plain front matter.
 */
export function forAntigravity(text: string, name: string): AgySkill {
  const { fields, body } = frontOf(text)
  const implicit = fields.get('disable-model-invocation')?.toLowerCase() !== 'true'
  const description = (fields.get('description') ?? '').slice(0, 1000)
  let said = body.replaceAll('${CLAUDE_SESSION_ID}', '$ANTIGRAVITY_CONVERSATION_ID')
  let commands = 0
  said = said.replace(LOADED_COMMAND, (_line, command: string) => {
    commands += 1
    return [
      'Run this command first, with your shell tool, before going on (Claude Code runs it when the skill loads; the Antigravity CLI does not). It talks to Kehikot on this computer, at 127.0.0.1: if the terminal sandbox keeps it from connecting, ask to run it outside the sandbox. What it prints is what stands here:',
      '',
      '```sh',
      command,
      '```',
    ].join('\n')
  })
  const notes: string[] = []
  if (said.includes('$ARGUMENTS')) notes.push(`\`$ARGUMENTS\` below is whatever the person wrote after \`/${name}\` (nothing, when they wrote nothing). Put their words in its place, quoted for the shell, in any command you run from this skill.`)
  if (commands) notes.push('A fenced command that says to run it first stands where Claude Code would have put its output: run it, then read on.')
  if (!implicit) notes.push(`Only the person runs this skill, by typing \`/${name}\`. Never use it on your own.`)
  const front = ['---', `name: ${name}`, `description: ${yamlString(description)}`, '---', ''].join('\n')
  const note = notes.length ? `> For the Antigravity CLI: ${notes.join(' ')}\n\n` : ''
  return { name, description, implicit, text: `${front}${note}${said.replace(/^\s*\n/, '')}` }
}
