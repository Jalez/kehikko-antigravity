import { describe, expect, test } from 'bun:test'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { activityItemsSchema } from 'kehikot-module-protocol'
import { CANT_TELL } from 'kehikot-agent-kit/serve/needs-you'

import { activityRows, movedWord, waitingOf, type Run } from '../live.ts'
import { born, recordedFolder, readPlaces } from '../record.ts'
import { sessionFlags, settingIssue, settingsOf, DEFAULTS } from '../settings.ts'

/*
 * A needs-you item says its place and what it waits for (Jalez/kehikko#561), and a conversation keeps the folder it was
 * started in (protocol 2.117.0): the kit's rules, as this module feeds them.
 */

const run = (over: Record<string, unknown>): Run =>
  ({ what: 'session', ended: false, state: 'needs-you', id: 'a', settled: 'a', label: 'draft', at: { epic: 'thesis', parts: ['results'], space: ['thesis', 'results', 'tables'], kehikko: { key: '4072c9e5' } }, stateSince: 1000, background: 0, turned: true, seen: false, looking: new Set(), projectPath: '/p', cwd: '/p', ...over }) as unknown as Run

describe('what a session waits for', () => {
  test('its question tool: the question its arguments say', () => {
    expect(waitingOf({ toolCall: { name: 'ask_question', args: { question: 'Which table?' } } })).toEqual({ question: 'Which table?' })
  })

  test('nothing said (a permission prompt over OSC names no tool): null, and the item says it can’t tell', () => {
    expect(waitingOf(undefined)).toBeNull()
    expect(waitingOf({ toolCall: { name: 'ask_question', args: {} } })).toBeNull()
    expect(activityRows([run({})])[0]!.detail).toBe(CANT_TELL)
  })

  test('the item names the whole space and the question, answered in the session', () => {
    const [row] = activityRows([run({ waiting: { question: 'Which table?' } })])
    expect(row!.place).toEqual({ epic: 'thesis', parts: ['results'], space: ['thesis', 'results', 'tables'], kehikko: '4072c9e5' })
    expect(row!.detail).toBe('asks: Which table?')
    expect(row!.question).toEqual({ text: 'asks: Which table?', to: { module: 'kehikot.antigravity', session: 'a' } })
    expect(activityItemsSchema.safeParse([row]).success).toBe(true)
  })
})

describe('the folder a conversation runs in', () => {
  test('is kept at birth and read back; none for one in the project', () => {
    const project = realpathSync(mkdtempSync(join(tmpdir(), 'kehikko-antigravity-folder-')))
    try {
      const place = { epic: 'thesis', parts: [], kehikko: null }
      born(project, place as never, '11111111-1111-4111-8111-111111111111', null, { folder: '/somewhere/worktree' })
      born(project, place as never, '22222222-2222-4222-8222-222222222222', null, {})
      expect(recordedFolder(project, '11111111-1111-4111-8111-111111111111')).toBe('/somewhere/worktree')
      expect(recordedFolder(project, '22222222-2222-4222-8222-222222222222')).toBeNull()
      const read = readPlaces(project)
      expect(read.ok && read.value.sessions['22222222-2222-4222-8222-222222222222']!.folder).toBeUndefined()
    } finally {
      rmSync(project, { recursive: true, force: true })
    }
  })

  test('a run in its worktree has not moved; one whose project was renamed has', () => {
    expect(movedWord({ projectPath: '/p', cwd: '/p-wt', folder: '/p-wt' }).moved).toBeNull()
    expect(movedWord({ projectPath: '/q', cwd: '/p', folder: null }).moved).toBe('/q')
  })
})

describe('a model name, by the kit’s one rule', () => {
  test('spaces and brackets are taken, read back and passed; a quote or a leading dash is not', () => {
    expect(settingIssue('model', 'Gemini 3.8 Flash (High)')).toBeNull()
    expect(settingsOf({ model: 'Gemini 3.8 Flash (High)' }).model).toBe('Gemini 3.8 Flash (High)')
    expect(sessionFlags({ ...DEFAULTS, model: 'Gemini 3.8 Flash (High)' })).toEqual(['--model', 'Gemini 3.8 Flash (High)'])
    expect(settingIssue('model', '--yolo')).not.toBeNull()
    expect(sessionFlags({ ...DEFAULTS, model: 'x" --yolo' })).toEqual([])
  })
})
