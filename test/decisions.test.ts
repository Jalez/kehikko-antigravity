import { expect, test } from 'bun:test'
import { keepDecision, pendingDecisions } from 'kehikot-agent-kit/run/decisions'
import { chatDecision, decisionRows } from '../decisions.ts'
import { tidy } from '../recordModel.ts'

test('legacy questions keep their address and choices through migration and closure', () => {
  const decision = { at: 7, text: 'Which?', choices: ['A', 'B'] }
  const session = tidy({ sessions: { chat: { decision }, older: { decision: { at: 8, text: 'Why?' } } } }).sessions
  expect(session.older?.decision?.choices).toEqual([])
  const chat = session.chat!
  const original = decisionRows(chat, '/test', 'chat', undefined, 9)[0]!
  expect(original.id).toBe('chat:decision:legacy-7')
  expect(original.question?.choices).toEqual(['A', 'B'])
  keepDecision(chat, { ...decision, id: 'deadbeef', at: 10 })
  expect(chatDecision(chat, 'reply legacy-7 A', 11)).toBeTruthy()
  const restored = tidy({ sessions: { chat: { ...chat, decision } } }).sessions.chat!
  expect(chatDecision(restored, 'cancel legacy-7', 12)).toBeNull()
  expect(pendingDecisions(restored).map(one => one.id)).toEqual(['deadbeef'])
  expect(restored.decisions?.[0]?.closed).toEqual({ kind: 'answered', at: 11, answer: 'A' })
})

test('stale short codes and unconfirmed replacements leave pending decisions alone', () => {
  const chat = { decisions: ['aaaaaaaa-1', 'aaaaaaaa-2'].map(id => ({ id, at: 1, text: 'Proceed?', choices: [] })) }
  expect(chatDecision(chat, 'supersede aaaaaaaa-2 aaaaaaaa-1', 2)).toBeNull()
  expect(chatDecision(chat, 'supersede aaaaaaaa-1 unknown', 2)).toBeNull()
  expect(chatDecision(chat, 'cancel aaaaaaaa-1', 3)).toBeTruthy()
  expect(chatDecision(chat, 'reply aaaaaaaa yes', 4)).toBeNull()
  expect(pendingDecisions(chat).map(one => one.id)).toEqual(['aaaaaaaa-2'])
})
