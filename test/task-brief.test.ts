import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

import { startTask, type AdoptNeeds } from '../adopt.ts'
import { Runs, TASK_SETTLE_MS, headless, type Viewer } from '../live.ts'
import { PROGRAM } from '../program.ts'
import { spawnPty } from '../pty.ts'
import { readPlaces } from '../record.ts'

/**
 * A task's brief is never lost in silence, given twice, or typed into a question (`task` in live.ts).
 *
 * The real `Runs`, the real `program.ts`, a real pty and the real reports (`tell.sh` and `status.sh`, to a
 * server of this test's own), running the stand-in `agy` in a folder it does not trust (STANDIN_TRUST): it
 * asks before it takes anything. What the question read is in `trust-heard`; what a conversation was given
 * is its transcript, written by the stand-in. Time is moved on rather than waited for.
 */

const made: string[] = []
const dir = (name: string) => {
  const one = realpathSync(mkdtempSync(join(tmpdir(), `kehikko-antigravity-brief-${name}-`)))
  made.push(one)
  return one
}
afterAll(() => {
  for (const one of made) rmSync(one, { recursive: true, force: true })
})

const had = { ...process.env }
const opened: Runs[] = []
const servers: Server[] = []
afterEach(() => {
  for (const runs of opened.splice(0)) runs.endAll()
  for (const server of servers.splice(0)) server.close()
  for (const name of ['PATH', 'HOME', 'STANDIN_TRUST', 'STANDIN_NOKIT']) {
    if (had[name] === undefined) delete process.env[name]
    else process.env[name] = had[name]
  }
})

const until = async (what: () => boolean, ms = 10_000) => {
  const end = Date.now() + ms
  while (!what()) {
    if (Date.now() > end) throw new Error(`never: ${what}`)
    await new Promise((done) => setTimeout(done, 20))
  }
}
const quietly = (ms: number) => new Promise((done) => setTimeout(done, ms))

type Reported = { session: string; conversation: string | null; outcome: string; why: string }

/** A folder, an Antigravity that does not trust it yet, and a module: its clock can be moved on. */
async function machine(options: { trust?: boolean; kit?: boolean } = {}) {
  const bin = dir('bin')
  for (const name of ['agy', 'agy.ts']) {
    copyFileSync(join(import.meta.dir, 'stand-in', name), join(bin, name))
    chmodSync(join(bin, name), 0o755)
  }
  const home = dir('home')
  process.env.PATH = `${bin}${delimiter}${had.PATH ?? ''}`
  process.env.HOME = home
  if (options.trust !== false) process.env.STANDIN_TRUST = '1'
  else delete process.env.STANDIN_TRUST
  if (options.kit === false) process.env.STANDIN_NOKIT = '1'
  else delete process.env.STANDIN_NOKIT
  const project = dir('project')
  const kept = join(home, '.gemini', 'antigravity-cli')
  let skew = 0
  const mine: Runs[] = []
  /* Where a session's hooks report: on a port the system gave. */
  const server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? '/', 'http://127.0.0.1')
    const session = searchParams.get('session') ?? ''
    const secret = String(request.headers['x-module-ticket'] ?? '')
    const took = mine.some((runs) => (pathname === '/api/state' ? runs.heard(session, secret, searchParams.get('event') ?? '', searchParams.get('thread')) : pathname === '/api/status' ? runs.statused(session, secret, searchParams) : false))
    request.resume()
    response.writeHead(took ? 204 : 403).end()
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const port = (server.address() as AddressInfo).port
  servers.push(server)
  const module = () => {
    const runs = new Runs({
      program: PROGRAM,
      heldWait: 0,
      every: null,
      watchEvery: null,
      meterEvery: null,
      grace: 10,
      now: () => Date.now() + skew,
      screen: headless,
      port: () => port,
      doors: async () => null,
      place: async () => null,
      host: null,
      configBase: home,
      spawn: (file, args, asked) => spawnPty(file, args, { name: 'xterm-256color', ...asked }),
    })
    opened.push(runs)
    mine.push(runs)
    return runs
  }
  const runs = module()
  const reports: Reported[] = []
  const fetch = (async (_url: string, init?: RequestInit) => {
    reports.push((JSON.parse(String(init?.body)) as { params: Reported }).params)
    return Response.json({ ok: true, data: { outcome: 'told', why: '' } })
  }) as unknown as typeof globalThis.fetch
  const task: AdoptNeeds['task'] = (p, place, b, title, id) => runs.task(p, place, b, title, undefined, id)
  return {
    project,
    runs,
    module,
    reports,
    later: (ms: number) => void (skew += ms),
    start: (brief: string) =>
      startTask(
        { project, brief, place: null, title: 'Thing' },
        { program: PROGRAM, task, report: { env: { KEHIKOT_HOST: 'http://127.0.0.1:4170' }, fetch, log: () => {} } } as unknown as AdoptNeeds,
      ),
    /** What the trust question read, a line each. */
    heard: () => (existsSync(join(kept, 'trust-heard')) ? readFileSync(join(kept, 'trust-heard'), 'utf8').split('\n').slice(0, -1) : []),
    /** Every prompt any conversation was given. */
    given: () =>
      (existsSync(join(kept, 'brain')) ? readdirSync(join(kept, 'brain'), { recursive: true }) : [])
        .map(String)
        .filter((file) => file.endsWith('transcript.jsonl'))
        .flatMap((file) => readFileSync(join(kept, 'brain', file), 'utf8').split('\n').filter(Boolean))
        .map((row) => JSON.parse(row) as { type: string; text: string })
        .flatMap((row) => (row.type === 'user' ? [row.text] : [])),
    /** The label the record has for a conversation. */
    label: (session: string) => {
      const read = readPlaces(project)
      return read.ok ? read.value.sessions[session]?.label : undefined
    },
  }
}

/** Wait until the run's program has asked whether to trust the folder. */
const asking = async (m: Awaited<ReturnType<typeof machine>>, count = 1) => {
  await until(() => m.runs.sessions().length >= count)
  await quietly(600)
}
/** Past the wait a task is given. */
const PAST = TASK_SETTLE_MS + 1_000

describe('a task whose program asks something before it takes the brief', () => {
  test('never answered: reported failed, in words, with nothing typed into it; answered later, the brief is given once', async () => {
    const m = await machine()
    const said = await m.start('Review !4721.')
    expect(said).toMatchObject({ outcome: 'started', pending: true })
    await asking(m)
    expect(m.reports).toEqual([])
    m.later(PAST)
    await until(() => m.reports.length > 0)
    expect(m.reports[0]).toMatchObject({ session: said.session!, conversation: null, outcome: 'failed' })
    expect(m.reports[0]!.why).toMatch(/has not said that it took the task/)
    expect(m.reports[0]!.why).toMatch(/trust this folder/)
    expect(m.reports[0]!.why).toMatch(/open the conversation and answer it/)
    expect(m.heard()).toEqual([])
    expect(m.given()).toEqual([])
    /* The person can open it: the handle they were given stands for it, and it still runs. */
    const run = m.runs.sessions()[0]!
    expect(m.runs.find(said.session!)).toBe(run)
    expect(run.ended).toBe(false)
    const viewer = { output() {}, say() {}, close() {} } as unknown as Viewer
    expect(m.runs.taskTarget(said.session!)).not.toBeNull()
    expect(await m.runs.open({ what: 'session', projectPath: m.project, place: run.at!, session: run.id, cols: 80, rows: 24 }, viewer)).toBe(run)
    m.runs.type(run, '\r')
    await until(() => m.given().length > 0 && run.settled !== null)
    await quietly(1_200)
    expect(m.given()).toEqual(['Review !4721.'])
    expect(m.heard()).toEqual([''])
    expect(m.reports).toHaveLength(1)
    /* And it is that conversation the handle stands for now, called by its task. */
    expect(m.runs.sessionOf(said.session!)).toBe(run.settled!)
    expect(m.label(run.settled!)).toBe('Thing')
  }, 20_000)

  test('answered within the wait: reported started, with the brief given once', async () => {
    const m = await machine()
    await m.start('Review !4721.')
    await asking(m)
    m.later(TASK_SETTLE_MS - 20_000)
    await quietly(900)
    expect(m.reports).toEqual([])
    const run = m.runs.sessions()[0]!
    m.runs.type(run, '1\r')
    await until(() => m.reports.length > 0)
    expect(m.reports[0]).toMatchObject({ conversation: run.settled, outcome: 'started' })
    expect(run.settled).not.toBeNull()
    await quietly(800)
    expect(m.given()).toEqual(['Review !4721.'])
    expect(m.heard()).toEqual(['1'])
  }, 20_000)

  test('answered no, or ended before the answer: reported failed, and nothing is given', async () => {
    const m = await machine()
    await m.start('Review !4721.')
    await asking(m)
    m.runs.type(m.runs.sessions()[0]!, '2\r')
    await until(() => m.reports.length > 0)
    expect(m.reports[0]).toMatchObject({ conversation: null, outcome: 'failed' })
    expect(m.reports[0]!.why).toMatch(/ended before it took the task/)
    expect(m.given()).toEqual([])
    expect(m.heard()).toEqual(['2'])
  }, 20_000)

  test('two starts: each question is its own, and each brief goes to its own conversation once', async () => {
    const m = await machine()
    await m.start('The first.')
    await m.start('The second.')
    await asking(m, 2)
    m.later(PAST)
    await until(() => m.reports.length === 2)
    expect(m.reports.map((one) => one.outcome)).toEqual(['failed', 'failed'])
    const [one, two] = m.runs.sessions()
    m.runs.type(one!, '\r')
    await until(() => m.given().length === 1)
    m.runs.type(two!, '\r')
    await until(() => m.given().length === 2)
    await quietly(800)
    expect(m.given().sort()).toEqual(['The first.', 'The second.'])
    expect(m.heard()).toEqual(['', ''])
  }, 20_000)

  test('a person who looks and leaves ends nothing, and a question left for hours is not put away', async () => {
    const m = await machine()
    await m.start('Review !4721.')
    await asking(m)
    const run = m.runs.sessions()[0]!
    const viewer = { output() {}, say() {}, close() {} } as unknown as Viewer
    m.runs.attach(run, viewer, 80, 24, 'attached')
    m.runs.detach(run, viewer)
    await quietly(400)
    expect(run.ended).toBe(false)
    m.later(5 * 60 * 60_000)
    expect(m.runs.rest()).toEqual([])
    expect(run.ended).toBe(false)
    m.runs.type(run, '\r')
    await until(() => m.given().length > 0)
    expect(m.given()).toEqual(['Review !4721.'])
    /* Once it has the brief it is a session like any other. */
    await until(() => run.settled !== null && run.state === 'finished')
    m.later(5 * 60 * 60_000)
    expect(m.runs.rest()).toEqual([run])
  }, 20_000)

  test('the module restarted at the question: nothing is typed anywhere, then or afterwards', async () => {
    const m = await machine()
    await m.start('Review !4721.')
    await asking(m)
    m.runs.endAll()
    await until(() => m.runs.sessions().length === 0)
    const again = m.module()
    again.know(m.project)
    await again.recovered(m.project)
    await quietly(500)
    expect(again.sessions()).toEqual([])
    expect(m.heard()).toEqual([])
    expect(m.given()).toEqual([])
  }, 20_000)
})

describe('a task with nothing asked', () => {
  test('is given the brief once, and reported started', async () => {
    const m = await machine({ trust: false })
    await m.start('Do the thing.')
    await until(() => m.reports.length > 0)
    expect(m.reports[0]!.outcome).toBe('started')
    await quietly(800)
    expect(m.given()).toEqual(['Do the thing.'])
  }, 20_000)

  test('a turn a hook reports is taken for it even before the conversation is named; what the terminal says is not', async () => {
    const m = await machine()
    const said = await m.start('Do the thing.')
    await asking(m)
    const run = m.runs.sessions()[0]!
    run.state = 'working'
    run.turned = true
    await quietly(600)
    expect(m.reports).toEqual([])
    expect(m.runs.heard(run.id, run.secret, 'PreInvocation', null)).toBe(true)
    await until(() => m.reports.length > 0)
    expect(m.reports[0]).toMatchObject({ conversation: said.session!, outcome: 'started' })
  }, 20_000)

  test('a brief that reads as a flag is given too, and never as one', async () => {
    const m = await machine({ trust: false })
    await m.start('- fix the list')
    await until(() => m.reports.length > 0)
    expect(m.reports[0]!.outcome).toBe('started')
    /* Started is said once the conversation exists, and Antigravity makes it before it writes the prompt
       into its transcript (the stand-in runs SessionStart in between): wait for the prompt, then for any second one. */
    await until(() => m.given().length > 0)
    await quietly(800)
    expect(m.given()).toEqual([' - fix the list'])
  }, 20_000)

  test('an Antigravity that takes no hooks cannot say whether it took the task: that is said, and it is not started again', async () => {
    const m = await machine({ trust: false, kit: false })
    await m.start('Do the thing.')
    await asking(m)
    m.later(PAST)
    await until(() => m.reports.length > 0)
    expect(m.reports[0]!.outcome).toBe('failed')
    expect(m.reports[0]!.why).toMatch(/not known whether it took the task/)
    expect(m.reports[0]!.why).toMatch(/before starting it again/)
    await quietly(500)
    expect(m.given()).toEqual(['Do the thing.'])
    expect(m.runs.sessions()).toHaveLength(1)
  }, 20_000)
})
