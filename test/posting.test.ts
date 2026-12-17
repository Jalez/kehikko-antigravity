import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { UNCHECKED_SAID, checkPosting, type Posting } from 'kehikot-agent-kit/serve/posting'

import { CLEAR, guard, type GuardNeeds } from '../context.ts'
import { folderOf, postingPort, saidVars } from '../posting.ts'

const SESSION = '11111111-1111-4111-8111-111111111111'
const TOKEN = 'T0kenT0kenT0kenT0kenT0kenT0kenT0kenT0ken_-x'
const CLEARED = JSON.stringify(CLEAR)
const POST = 'gh pr create --title "Faster" --body "It opens faster."'
const heard: { url: string; body: string }[] = []
let answer = { status: 200, body: CLEARED }
let server: Server
let origin = ''
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'posting-')))

beforeAll(async () => {
  server = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      heard.push({ url: request.url ?? '', body })
      response.writeHead(answer.status, { 'content-type': 'application/json' }).end(answer.status === 204 ? undefined : answer.body)
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => {
  server.close()
  rmSync(scratch, { recursive: true, force: true })
})

/** The folder `guard.sh` runs from, as a session's kit lays it out. */
function kit(at = origin, token = TOKEN): string {
  const dir = mkdtempSync(join(scratch, 'kit-'))
  mkdirSync(join(dir, 'kehikot'))
  writeFileSync(join(dir, 'kehikot', 'token'), token)
  writeFileSync(join(dir, 'kehikot', 'origin'), at)
  copyFileSync(join(import.meta.dir, '..', 'guard.sh'), join(dir, 'guard.sh'))
  return dir
}
const NOWHERE = 'http://127.0.0.1:9'
const call = (command: string) => ({ conversationId: SESSION, workspacePaths: ['/w'], lastUserInput: 'go', toolCall: { name: 'run_command', args: { CommandLine: command, Cwd: '/p' } } })

/** What the script printed for a hook's input. */
const printed = (dir: string, input: unknown, env: Record<string, string> = {}): Promise<string> =>
  new Promise((done) => {
    const child = spawn('/bin/sh', [join(dir, 'guard.sh'), 'PreToolUse'], { env: { PATH: '/usr/bin:/bin', KEHIKOT_GUARD_WAIT: '0', ...env } })
    let out = ''
    child.stdout.on('data', (chunk) => (out += chunk))
    child.on('close', () => done(out))
    child.stdin.on('error', () => {})
    child.stdin.end(JSON.stringify(input))
  })
const REFUSED = { decision: 'deny', reason: UNCHECKED_SAID }
/** What became of a command: `ran` as written, or refused in the words of the kit. */
const became = async (dir: string, command: string, env: Record<string, string> = {}) => {
  const out = await printed(dir, call(command), env)
  if (!out.includes('"deny"')) return 'ran'
  expect(JSON.parse(out)).toEqual(REFUSED)
  return 'refused'
}

describe('guard.sh and a command that may post (the names of the person’s other projects)', () => {
  test('it runs on an answer that says it was checked, and on nothing less; another command runs as before', async () => {
    const dir = kit()
    for (const [status, body, post] of [
      [200, CLEARED, 'ran'],
      [204, '', 'refused'],
      [200, '{"ok":true}', 'refused'],
      [200, '', 'refused'],
      [403, '{"ok":false}', 'refused'],
      [500, CLEARED, 'refused'],
      [503, CLEARED, 'refused'],
    ] as const) {
      answer = { status, body }
      expect([status, body, await became(dir, POST)]).toEqual([status, body, post])
      expect([status, body, await became(dir, 'git status')]).toEqual([status, body, 'ran'])
    }
  })

  test('the module is told, with where the session’s commands keep their files', async () => {
    answer = { status: 200, body: CLEARED }
    heard.length = 0
    await became(kit(), POST, { TMPDIR: '/var/t/' })
    await became(kit(), POST, { TMPDIR: '/a b&posts=0', KEHIKOT_DIRECT: '1' })
    expect(heard.map(({ url }) => url)).toEqual([`/api/guard?session=${SESSION}&direct=0&posts=1&tmpdir=/var/t/`, `/api/guard?session=${SESSION}&direct=1&posts=1`])
    expect(saidVars(new URL(`http://x${heard[0]!.url}`).searchParams)).toEqual({ TMPDIR: '/var/t/' })
  })

  test('nobody there, no key, no session: refused, and every other command still runs', async () => {
    for (const dir of [kit(NOWHERE), kit(origin, '')]) {
      expect(await became(dir, POST)).toBe('refused')
      expect(await became(dir, 'bun test')).toBe('ran')
    }
    expect(JSON.parse(await printed(kit(), { ...call('git push'), conversationId: undefined }))).toEqual(REFUSED)
  })

  test('every spelling that posts is known without the module, and what only reads, or only mentions one in an edit, is not', async () => {
    const gone = kit(NOWHERE)
    for (const command of ['git push', 'git -C x push -u origin HEAD', 'cd x && git push', 'echo hi\ngit push', 'rtk gh pr edit 4 -b x', '/opt/homebrew/bin/gh issue comment 4 -b x', 'gh -R a/b pr create -t x', 'gh release create v1', 'gh api -X PATCH repos/a/b/pulls/1', 'gh api repos/a/b/issues -ftitle=x', `gh api graphql -f query='mutation { x }'`, `cat > b.md <<'EOF'\n"x"\nEOF\ngh pr create -F b.md`, `${'x'.repeat(300_000)}; git push`])
      expect([command.slice(-60), await became(gone, command)]).toEqual([command.slice(-60), 'refused'])
    for (const command of ['git status', 'gh pr view 4 --comments', 'gh pr list', 'gh api repos/a/b/pulls/1', 'bun test', 'ls highpr']) expect([command, await became(gone, command)]).toEqual([command, 'ran'])
    expect(await printed(gone, { ...call(''), toolCall: { name: 'write_to_file', args: { TargetFile: '/x', CodeContent: 'gh pr create; git push' } } })).not.toContain('"deny"')
    /* The person's prompt is in the input too: it is no command. */
    expect(await printed(gone, { ...call('ls'), lastUserInput: 'say "hi", then gh pr create and git push it' })).not.toContain('"deny"')
  })

  test('it waits for Kehikot although Kehikot is known to be away', async () => {
    const dir = kit(NOWHERE)
    await became(dir, 'bun test')
    expect(existsSync(join(dir, 'kehikot', 'away'))).toBe(true)
    /* Back on another port: its registration is followed. */
    const registration = join(dir, 'registration.json')
    writeFileSync(join(dir, 'kehikot', 'registration'), registration)
    setTimeout(() => writeFileSync(registration, JSON.stringify({ url: origin })), 1000)
    answer = { status: 200, body: CLEARED }
    expect(await became(dir, POST, { KEHIKOT_GUARD_WAIT: '10' })).toBe('ran')
  }, 15_000)
})

describe('the module’s answer', () => {
  const asked = (command: string, more: { direct?: boolean; posting?: Posting; sure?: boolean } = {}) => {
    const seen: { command: string; cwd: string | null; vars: unknown }[] = []
    const needs = {
      program: { isId: () => true },
      startedOf: () => null,
      keptGuards: () => ({ at: Date.now(), guards: [] }),
      keepGuards: () => {},
      posting: async (text: string, cwd: string | null, vars: unknown) => (seen.push({ command: text, cwd, vars }), more.posting ?? { action: 'clear' }),
    } as unknown as GuardNeeds
    return guard({ session: SESSION, token: TOKEN, input: call(command), direct: more.direct, posting: { sure: more.sure ?? true, vars: { TMPDIR: '/t' } } }, needs).then((said) => ({ said, seen }))
  }

  test('checked: said so, only when the hook asks for that', async () => {
    expect(await asked('git push')).toEqual({ said: CLEAR, seen: [{ command: 'git push', cwd: '/p', vars: { TMPDIR: '/t' } }] })
    expect((await asked('git push', { sure: false })).said).toBeNull()
  })

  test('refused in the kit’s words, direct or not; not known: ask again', async () => {
    for (const direct of [false, true]) expect((await asked('git push', { direct, posting: { action: 'refuse', why: 'Line 4.' } })).said as unknown).toEqual({ decision: 'deny', reason: 'Line 4.' })
    expect((await asked('git push', { posting: { action: 'unknown' } })).said).toBe('unknown')
  })

  test('a call runs in the folder it names itself, else in the session’s', () => {
    expect(folderOf({}, '/p')).toBe('/p')
    for (const key of ['Cwd', 'cwd', 'workdir']) expect([folderOf({ [key]: '/q' }, '/p'), folderOf({ [key]: 'sub' }, '/p'), folderOf({ [key]: 'sub' }, null)]).toEqual(['/q', '/p/sub', null])
  })

  /* Every name is invented. */
  test('end to end: the host is asked, its answer refuses, and nothing said holds the name', async () => {
    const repo = mkdtempSync(join(scratch, 'repo-'))
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args])
    git('init', '-q', '-b', 'main')
    git('remote', 'add', 'origin', 'https://github.com/acme/our-app.git')
    git('commit', '-q', '--allow-empty', '-m', 'Seen in quill-harbor')
    const port = postingPort({}, { KEHIKOT_ORIGIN: origin, KEHIKOT_ORIGINS: origin }, ((url: string, init: RequestInit) => Bun.fetch(url, { ...init, signal: undefined })) as unknown as typeof fetch)
    heard.length = 0
    answer = { status: 200, body: JSON.stringify({ ok: true, named: [{ field: '0', line: 1 }] }) }
    const said = await checkPosting('git push', repo, port)
    expect(heard.map(({ url, body }) => [url, JSON.parse(body)])).toEqual([['/host/public-text', { target: 'acme/our-app', fields: [{ field: '0', text: 'Seen in quill-harbor\n' }] }]])
    expect(said.action === 'refuse' && said.why).toMatch(/the message of commit [0-9a-f]+, line 1/)
    expect(JSON.stringify(said)).not.toContain('quill-harbor')
    expect([await port.read(repo), await port.read('/dev/zero')]).toEqual([null, null])
    answer = { status: 503, body: '{}' }
    expect(await checkPosting('git push', repo, port)).toEqual({ action: 'unknown' })
  })
})
