import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { chmodSync, copyFileSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Runs, headless, type Opening, type Pty, type Run, type Viewer } from '../live.ts'
import { PROGRAM, READ_ONLY_ARGS, agentModes, spaceRunFlags, type Able, type Program } from '../program.ts'
import { born, follow, readPlaces, readSettings, startedForSpace, writeSettings, type NamedPlace } from '../record.ts'
import { DEFAULTS, SETTINGS, SPACE_RUN_YOURS, settingIssue, settingsOf } from '../settings.ts'

/**
 * "Permission mode for runs that spaces start" (`spaceRunMode`): a conversation Kehikot starts for a space
 * (`agent.tasks`'s `start`, `Runs.task`) runs in the person's mode for those, as `agy --mode`, at every start and
 * resume; one the person opens never does, one that only reads stays held to reading, and a copy that does not list
 * the mode gets nothing. Never `--dangerously-skip-permissions`. The program is a stand-in: nothing real runs.
 */

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const HERE: NamedPlace = { epic: 'thesis', parts: ['methods'], kehikko: { key: '4072c9e5' }, kehikkoName: 'writing' }
const TOKEN = 'kp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'

const made: string[] = []
const project = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kehikko-antigravity-space-run-')))
  made.push(dir)
  return dir
}
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

class FakePty implements Pty {
  pid = 0
  killed = false
  private exited: (exit: { exitCode: number }) => void = () => {}
  constructor(readonly file: string, readonly args: string[], readonly options: { cwd: string; cols: number; rows: number; env: NodeJS.ProcessEnv }) {}
  onData() {}
  onExit(heard: (exit: { exitCode: number }) => void) {
    this.exited = heard
  }
  write() {}
  resize() {}
  kill() {
    if (this.killed) return
    this.killed = true
    this.exited({ exitCode: 129 })
  }
}

class Watcher implements Viewer {
  output() {}
  say() {}
  close() {}
}

/** The modes agy 1.5.28's help lists for `--mode`. */
const LISTED = ['accept-edits', 'auto', 'plan']

const opened: Runs[] = []
afterEach(() => {
  for (const runs of opened.splice(0)) runs.endAll()
})

function world(options: { modes?: string[]; id?: string } = {}) {
  const ptys: FakePty[] = []
  const logged: string[] = []
  const program: Program = {
    ...PROGRAM,
    find: () => ({ file: '/fake/bin/agy', looked: [], usual: [] }),
    supports: async () => ({ ok: true, missing: null, tells: false, lists: true, names: false, configures: false, plugins: false, settings: false, reads: true, modes: options.modes ?? LISTED }),
    active: async () => ({ known: true, active: [] }),
    newId: () => options.id ?? A,
    settled: async (_projectPath, id) => id,
    topOf: async (_projectPath, id) => ({ id }),
    sessions: async () => [],
    environment: () => ({ PATH: '/bin' }),
  }
  const runs = new Runs({
    program,
    heldWait: 0,
    every: null,
    watchEvery: null,
    meterEvery: null,
    port: () => null,
    screen: headless,
    doors: async () => null,
    place: async () => null,
    log: (line) => void logged.push(line),
    spawn: (file, args, opts) => {
      const pty = new FakePty(file, args, opts)
      ptys.push(pty)
      return pty
    },
  })
  opened.push(runs)
  /** The `--mode` values a run was given, in order. */
  const modes = (at = 0) => {
    const args = ptys[at]!.args
    return args.flatMap((one, i) => (one === '--mode' ? [args[i + 1]!] : []))
  }
  return { runs, ptys, logged, modes }
}

/** A task Kehikot starts for a space, as `agent.tasks`'s `start` hands it here; its wait is cut short. */
const task = (w: ReturnType<typeof world>, dir: string, prepare = false) => w.runs.task(dir, HERE, 'Do the thing', 'Thing', 30, undefined, undefined, prepare)

/** A session the person opens (or one a page resumes), as a page asks for it. */
const open = async (w: ReturnType<typeof world>, dir: string, session: string | null = null) => {
  const ask: Extract<Opening, { what: 'session' }> = { what: 'session', projectPath: dir, place: HERE, session, cols: 100, rows: 30 }
  return (await w.runs.open(ask, new Watcher())) as Run
}

describe('a run Kehikot starts for a space', () => {
  test('runs in auto by default: the person did not have to choose', async () => {
    const dir = project()
    const w = world()
    await task(w, dir)
    expect(w.modes()).toEqual(['auto'])
    expect(w.ptys[0]!.args).not.toContain('--dangerously-skip-permissions')
    /* Recorded as started for a space once its conversation is known, so its resumes are too. */
    expect(w.runs.find(A)?.task).toBe(true)
    expect(startedForSpace(dir, A)).toBe(true)
  })

  test('in accept-edits when the person chose it', async () => {
    const dir = project()
    writeSettings(dir, { spaceRunMode: 'accept-edits' })
    const w = world()
    await task(w, dir)
    expect(w.modes()).toEqual(['accept-edits'])
  })

  test('with "Your default", no mode of its own: the project’s Agent mode decides, as before', async () => {
    const dir = project()
    writeSettings(dir, { spaceRunMode: SPACE_RUN_YOURS })
    const w = world()
    await task(w, dir)
    expect(w.modes()).toEqual([])
    writeSettings(dir, { spaceRunMode: SPACE_RUN_YOURS, mode: 'accept-edits' })
    const again = world({ id: B })
    await task(again, dir)
    expect(again.modes()).toEqual(['accept-edits'])
  })

  test('one --mode, never two: the person’s mode for space runs takes the place of the project’s', async () => {
    const dir = project()
    writeSettings(dir, { mode: 'plan' })
    const w = world()
    await task(w, dir)
    expect(w.modes()).toEqual(['auto'])
  })

  test('one that only reads stays held to reading: that wins', async () => {
    const dir = project()
    const w = world()
    await task(w, dir, true)
    expect(w.modes()).toEqual(['plan'])
    expect(w.ptys[0]!.args.slice(-READ_ONLY_ARGS.length)).toEqual([...READ_ONLY_ARGS])
  })

  test('a copy whose help does not list the mode gets none, and the log says so', async () => {
    const dir = project()
    const w = world({ modes: ['accept-edits', 'plan'] })
    await task(w, dir)
    expect(w.modes()).toEqual([])
    expect(w.logged.some((line) => line.includes('does not list the mode "auto"'))).toBe(true)
  })

  test('is recorded as one, so it runs in that mode whenever it is resumed; a copy of it is too', async () => {
    const dir = project()
    expect(born(dir, HERE, A, TOKEN, { task: true }).ok).toBe(true)
    expect(startedForSpace(dir, A)).toBe(true)
    const w = world()
    await open(w, dir, A)
    expect(w.modes()).toEqual(['auto'])
    expect(follow(dir, A, B).ok).toBe(true)
    expect(startedForSpace(dir, B)).toBe(true)
    const read = readPlaces(dir)
    expect(read.ok && read.value.sessions[B]?.task).toBe(true)
  })
})

describe('a conversation the person opens', () => {
  test('never gets the mode for space runs, new or resumed', async () => {
    const dir = project()
    const w = world()
    await open(w, dir)
    expect(w.modes()).toEqual([])
    expect(born(dir, HERE, B, TOKEN).ok).toBe(true)
    expect(startedForSpace(dir, B)).toBe(false)
    const again = world({ id: B })
    await open(again, dir, B)
    expect(again.modes()).toEqual([])
  })
})

describe('the setting', () => {
  test('is the person’s, defaults to auto, and offers no mode that approves everything', () => {
    const field = SETTINGS.find((one) => one.key === 'spaceRunMode')!
    expect(field).toMatchObject({ label: 'Permission mode for runs that spaces start', type: 'choice', default: 'auto', personOnly: true })
    expect(field.choices?.map((one) => one.value)).toEqual([SPACE_RUN_YOURS, 'auto', 'accept-edits'])
    expect(field.choices?.find((one) => one.value === 'accept-edits')?.label).toContain('stalls')
    expect(DEFAULTS.spaceRunMode).toBe('auto')
  })

  test('a value that is not a choice is refused, and one a hand-edited file holds reads as the default', () => {
    const dir = project()
    for (const bad of ['yolo', 'dangerously-skip-permissions', '--dangerously-skip-permissions', 'plan']) {
      expect(settingIssue('spaceRunMode', bad)).not.toBeNull()
      expect(settingsOf({ spaceRunMode: bad }).spaceRunMode).toBe('auto')
    }
    expect(writeSettings(dir, { spaceRunMode: 'accept-edits' }).ok).toBe(true)
    expect(readSettings(dir).spaceRunMode).toBe('accept-edits')
  })

  test('only auto or accept-edits become a flag, and only where the copy lists them', () => {
    const able: Pick<Able, 'modes'> = { modes: ['accept-edits', 'auto', 'plan', 'yolo'] }
    expect(spaceRunFlags('auto', able)).toEqual(['--mode', 'auto'])
    expect(spaceRunFlags('accept-edits', able)).toEqual(['--mode', 'accept-edits'])
    for (const other of ['yolo', 'plan', SPACE_RUN_YOURS, 'dangerously-skip-permissions', '']) expect(spaceRunFlags(other, able)).toEqual([])
    expect(spaceRunFlags('auto', { modes: ['accept-edits', 'plan'] })).toEqual([])
    expect(spaceRunFlags('auto', {})).toEqual([])
  })
})

describe('which modes a copy has', () => {
  test('read off its help', () => {
    expect(agentModes('  --mode                          Set the agent execution mode for this session (accept-edits, auto, plan)\n  --model  Model')).toEqual(LISTED)
    expect(agentModes('  --model  Model for the current CLI session\n')).toEqual([])
  })

  test('the stand-in’s help, with and without auto', async () => {
    const bin = project()
    for (const name of ['agy', 'agy.ts']) {
      copyFileSync(join(import.meta.dir, 'stand-in', name), join(bin, name))
      chmodSync(join(bin, name), 0o755)
    }
    expect((await PROGRAM.supports(join(bin, 'agy'))).modes).toEqual(LISTED)
    const other = project()
    for (const name of ['agy', 'agy.ts']) copyFileSync(join(import.meta.dir, 'stand-in', name), join(other, name))
    await Bun.write(join(other, 'agy'), `#!/bin/sh\nSTANDIN_NOAUTO=1 exec "${join(bin, 'agy')}" "$@"\n`)
    chmodSync(join(other, 'agy'), 0o755)
    expect((await PROGRAM.supports(join(other, 'agy'))).modes).toEqual(['accept-edits', 'plan'])
  })
})
