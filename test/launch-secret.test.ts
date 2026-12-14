import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { mintLaunchSecret } from 'kehikot-module-protocol/serve'

import { hostPlace, launchKey, mcpConfigJson, type SessionDoor } from '../doorConfig.ts'
import { fill, launchKeyFile, LAUNCH_KEY_SLOT, skillTemplate } from '../skills.ts'

/* Protocol 2.148.0: a host that keeps a launch secret answers a program's door only with it. An
   Antigravity session's `mcp_config.json` (0600, in a 0700 folder) carries it as each door's
   `Authorization` header, since that file names no variable expansion; this module's own write to the
   host carries it; and `/kehikot-here`'s curl reads it from the host's 0600 file (2.152.0). Without
   one, nothing changes. */

const DOORS: SessionDoor[] = [{ module: 'kehikot.notes', name: 'notes', url: 'http://127.0.0.1:4170/m/kehikot.notes/mcp?kehikot-place=t', transport: 'http' }]
const SECRET = mintLaunchSecret()

describe('the doors a session is given', () => {
  test('carry the launch key as each door’s bearer token', () => {
    const { json, names } = mcpConfigJson(DOORS, SECRET)
    expect(names).toEqual(['notes'])
    expect(JSON.parse(json)).toEqual({ mcpServers: { notes: { url: DOORS[0]!.url, headers: { Authorization: `Bearer ${SECRET}` } } } })
  })

  test('without a secret (an older host) they are as they were', () => {
    expect(JSON.parse(mcpConfigJson(DOORS, null).json)).toEqual({ mcpServers: { notes: { url: DOORS[0]!.url } } })
  })
})

describe('the module’s own POST /host/place', () => {
  const ask = async (env: Record<string, string>) => {
    let sent: Headers | null = null
    await hostPlace(
      { projectPath: '/p', projectId: null, token: 'a'.repeat(43), kehikko: null },
      {
        env: { KEHIKOT_HOST: 'http://127.0.0.1:4170', ...env },
        fetch: (async (_url: string, init: RequestInit) => {
          sent = new Headers(init.headers)
          return Response.json({ ok: false })
        }) as unknown as typeof fetch,
      },
    )
    return sent as Headers | null
  }

  test('carries the launch key when the module was started with one, and nothing new without', async () => {
    expect((await ask({ KEHIKOT_LAUNCH_SECRET: SECRET }))?.get('authorization')).toBe(`Bearer ${SECRET}`)
    expect((await ask({}))?.get('authorization')).toBeNull()
  })
})

describe('/kehikot-here reads the launch key from the host’s file', () => {
  test('both of its curls send it from the file the module filled in, never the key itself', () => {
    const file = '/Users/a/Library/Application Support/Kehikot/launch/4170'
    const { text } = fill(skillTemplate('kehikot-here')!, 'http://127.0.0.1:21417', file)
    expect(text).not.toContain(LAUNCH_KEY_SLOT)
    const curls = text.split('\n').filter((line) => /^\s*curl /.test(line))
    expect(curls).toHaveLength(2)
    for (const curl of curls) {
      expect(curl).toContain(`--variable 'kehikotKey@${file}'`)
      expect(curl).toContain(`--expand-header 'Authorization: Bearer {{kehikotKey:trim}}'`)
    }
  })

  test('the file is the host’s that started the module, by port', () => {
    expect(launchKeyFile({ KEHIKOT_HOST: 'http://127.0.0.1:4180', KEHIKOT_LAUNCH_DIR: '/scratch/launch' })).toBe('/scratch/launch/4180')
  })
})

/* docs/launch-secret.md in the host: before the host requires the key it hands modules none, so the key the
   sessions carry is read from the host's file (protocol 2.178.0, `launchKeyOf`) — and is in their doors the
   day the host starts asking. */
describe('the key before the host asks for it', () => {
  test('the one this module was started with, else the host’s file for its port, else none', () => {
    const dir = mkdtempSync(join(tmpdir(), 'antigravity-launch-key-'))
    const launch = join(dir, 'launch')
    mkdirSync(launch, { mode: 0o700 })
    const kept = mintLaunchSecret()
    writeFileSync(join(launch, '4180'), `${kept}\n`, { mode: 0o600 })
    const env = { KEHIKOT_HOST: 'http://127.0.0.1:4180', KEHIKOT_LAUNCH_DIR: launch }
    expect(launchKey(env)).toBe(kept)
    expect(launchKey({ ...env, KEHIKOT_LAUNCH_SECRET: SECRET })).toBe(SECRET)
    expect(launchKey({ KEHIKOT_HOST: 'http://127.0.0.1:4181', KEHIKOT_LAUNCH_DIR: launch })).toBeNull()
    expect(JSON.parse(mcpConfigJson(DOORS, launchKey(env)).json).mcpServers.notes.headers).toEqual({ Authorization: `Bearer ${kept}` })
  })
})
