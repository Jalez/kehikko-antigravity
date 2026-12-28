import { randomBytes } from 'node:crypto'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ID } from './manifest.ts'
import { launchHeaders } from 'kehikot-module-protocol/serve'
import { sessionDoors, type SessionDoor, configRemover, serverName } from 'kehikot-agent-kit/serve/host-place'
export { hostChangesOf, kehikkoSkillsOf, onStartingHost, type DoorsAsked, type ModuleOn, type SessionDoor, type HostPlace } from 'kehikot-agent-kit/serve/host-place'

/**
 * A session's Kehikot doors, each carrying its place (protocol 2.4.0).
 *
 * When this module starts or resumes a conversation it asks the host for the
 * doors the session should have — the host's own and those of the modules on
 * the place's kehikko — with the conversation's token on every URL
 * (`?kehikot-place=<token>`), and hands them to the CLI for that one
 * process in its own folder's `.agents/mcp_config.json` (`mcpConfigJson`). Every door the session calls then knows
 * which conversation is calling, and answers from this module's record of it
 * (`/api/kehikot/place`), whatever the person has switched the screen to.
 *
 * ## The names
 *
 * Each door goes under the name the person's agent config ALREADY uses for it
 * (the host reads that), so the session's entry replaces theirs by name — no
 * second copy of the same tools — and the person's other servers are kept. A door the person never connected is
 * added under the name the container's plug would give it.
 */

/** The name this module's own door goes under in a session's config when the host did not hand it (`withOwnDoor`): the one the notes name. */
export const OWN_DOOR = 'kehikko-antigravity'
export const { withOwnDoor, hostOrigins, launchKey, hostDoors, hostPlace } = sessionDoors(ID, OWN_DOOR, () => process.env)
export const removeConfig = configRemover(rmSync)
export const freshToken = (): string => randomBytes(32).toString('base64url')

/** A door's name as a server name in `mcp_config.json`: letters, digits, `_` and `-`. */
export { serverName }

/**
 * The `.agents/mcp_config.json` that gives one session these doors, in its own folder (skills.ts):
 * `{ "mcpServers": { "<name>": { "url": "…" } } }`, the CLI's documented schema (a remote server is
 * `url`, "Streamable HTTP"; "the legacy HTTP+SSE transport is not supported", so an `sse` door is
 * left out). The folder is a workspace root of that one session (`--add-dir`), and the CLI reads
 * `mcp_config.json` at every workspace root beside the person's own `~/.gemini/config/
 * mcp_config.json`, which is never written. Not measured with an account: whether a workspace server
 * replaces a person's server of the same name is the CLI's to decide.
 *
 * ## The token is in a file
 *
 * The door's address — and the place token in it — is in this 0600 file, in a 0700 folder of this
 * user's. The token is a pointer, not a credential (protocol 2.4.0, `PLACE_PARAM`): it names one
 * conversation's record and grants nothing a call could not do by naming the place. The agent can
 * read the folder (it is its workspace), which is no more than the doors it already calls.
 *
 * ## The launch key is written as it is
 *
 * A host that keeps a launch secret (protocol 2.148.0) answers a door only with it, as the bearer
 * token. Antigravity's `mcp_config.json` takes `headers` for a server, and its documentation names no
 * variable expansion in them, so the header is written whole — into this same 0600 file in a 0700
 * folder, removed with the session. Without a secret (an older host) the doors are as they were.
 */
export function mcpConfigJson(doors: readonly SessionDoor[], secret: string | null = launchKey()): { json: string; names: string[] } {
  const servers: Record<string, { url: string; headers?: { Authorization: string } }> = {}
  const headers = secret ? { Authorization: launchHeaders(secret).authorization! } : null
  for (const door of doors) {
    if (door.transport !== 'http') continue
    const name = serverName(door.name)
    if (Object.hasOwn(servers, name)) continue
    servers[name] = headers ? { url: door.url, headers } : { url: door.url }
  }
  return { json: `${JSON.stringify({ mcpServers: servers }, null, 2)}\n`, names: Object.keys(servers) }
}

/** Where a session's folders are kept: this user's temporary folder, readable by this user alone. */
export function configDirOf(base = tmpdir()): string {
  return join(base, `kehikot-antigravity-${process.getuid?.() ?? 'user'}`)
}
