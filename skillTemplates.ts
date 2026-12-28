import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { hereSkill, launchKeyFile as keyFor, type ConvertedSkill, convertSkill } from 'kehikot-agent-kit/serve/skill-templates'
import { join } from 'node:path'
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

export const launchKeyFile = (env: Record<string, string | undefined> = process.env) => keyFor(env)
export { ORIGIN_SLOT, VERSION_SLOT, LAUNCH_KEY_SLOT } from 'kehikot-agent-kit/serve/skill-templates'

export const { serveFrom, servedOrigin, skillTemplate, fill, skillText, skillDeclarations, skillAt, isSkillPath } = hereSkill(PREFERRED_PORT, 'Type /kehikot-here in an Antigravity CLI conversation to assign that conversation to the kehikko on screen in Kehikot.', {
  read: name => readFileSync(join(PLUGIN_DIR, 'skills', name, 'SKILL.md'), 'utf8'),
  sha256: text => createHash('sha256').update(text).digest('hex'),
  onOrigin: origin => { served = origin },
  launchKey: launchKeyFile,
})
export let served = servedOrigin()

export const KEHIKKO_MODULE = 'kehikko-skill'
export const KEHIKKO_BY = 'this kehikko'

export type AgySkill = ConvertedSkill

export function forAntigravity(text: string, name: string): AgySkill {
  return convertSkill(text, name, {
    provider: 'the Antigravity CLI',
    source: 'Claude Code',
    sessionSlot: '${CLAUDE_SESSION_ID}',
    session: '$ANTIGRAVITY_CONVERSATION_ID',
    command: 'Run this command first, with your shell tool, before going on (Claude Code runs it when the skill loads; the Antigravity CLI does not). It talks to Kehikot on this computer, at 127.0.0.1: if the terminal sandbox keeps it from connecting, ask to run it outside the sandbox. What it prints is what stands here:',
  })
}
