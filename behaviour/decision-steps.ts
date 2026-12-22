import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { answer } from '../doors.ts'
import { expect } from 'bun:test'
import { defineSteps } from 'kehikot-agent-kit/behaviour/gherkin'
import { agentMessageSchema, typedMessages } from 'kehikot-module-protocol'
import { Runs, headless, rememberPlaced } from '../live.ts'
import { ID } from '../manifest.ts'
import { PROGRAM } from '../program.ts'
import { born, flushRecord, readPlaces } from '../record.ts'
import type { AntigravityWorld } from './world.ts'

async function questions(w: AntigravityWorld) {
  const session = w.conversation('Decision')
  const place = { epic: 'auth', parts: [], kehikko: { key: 'k1a2b3c4' } }
  const project = w.project
  expect(born(project, place, session, null).ok).toBe(true)
  let time = Date.now()
  const make = () => new Runs({
    program: { ...PROGRAM, active: async () => ({ known: true, active: [] }) },
    spawn: () => ({ pid: 0, write() {}, resize() {}, kill() {}, onData() {}, onExit() {} }),
    now: () => time, port: () => 9, doors: async () => [], place: async () => null,
    screen: headless, every: null, watchEvery: null, meterEvery: null,
  })
  let runs = make()
  const live = await runs.open({ what: 'session', projectPath: project, place, session, cols: 80, rows: 24 }, { output() {}, say() {}, close() {} })
  if ('code' in live) throw new Error(live.why)
  const token = live.token!
  const signal = (event: string) => expect(runs.heard(live.id, live.secret, event, session)).toBe(true)
  const ask = () => {
    signal('PreInvocation')
    expect(runs.tellFinished(token, 'needs-decision', 'Proceed?', ['Yes', 'No'])).toBeTruthy()
    signal('Stop')
    return live.decision!.id
  }
  const first = ask()
  const second = ask()
  const pending = async () => (await runs.inboxOf(project)).filter(row => row.event === 'needs-decision')
  const item = (id: string) => `${session}:decision:${id}`
  const code = async (id: string) => (await pending()).find(row => row.id === item(id))!.detail.split(' ')[4]!
  const chat = (text: string) => runs.context('PreInvocation', session, token, text)
  const history = () => {
    const read = readPlaces(project)
    if (!read.ok) throw new Error(read.error)
    return read.value.sessions[session]!.decisions!
  }
  const message = agentMessageSchema.parse({
    id: 1, at: new Date().toISOString(), from: { module: 'kehikot.inbox', name: 'Inbox', person: true, session: null, place: { epic: null, kehikko: null } },
    to: { session: { module: ID, session } }, answers: 'Proceed?', answerItem: { module: ID, id: item(first) }, body: 'Yes',
  })
  return {
    async adopted() {
      rememberPlaced(token, project)
      const said = await answer('POST', '/mcp', new URLSearchParams({ 'kehikot-place': token }), {
        jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name: 'tell_finished', arguments: { event: 'needs-decision', label: 'Which branch?', choices: ['Main', 'Release'] } },
      }, null)
      expect(said?.status).toBe(200)
      flushRecord()
      runs = make()
      runs.know(project)
      expect(await pending()).toHaveLength(3)
      const question = (await pending()).find(row => row.question?.text === 'Which branch?')!
      expect(question.question?.choices).toEqual(['Main', 'Release'])
      const choice = question.question!.choices![1]!
      runs.received(token, [{ ...message, answers: question.question!.text, answerItem: { module: ID, id: question.id }, body: choice }])
      expect(history().at(-1)?.closed).toEqual({ at: time, kind: 'answered', answer: 'Release' })
    },
    async unrelated() {
      runs.type(live, 'New task\r')
      signal('PreInvocation')
      runs.tellFinished(token, 'done', '')
      signal('Stop')
      time += 60_000
      runs.heardPrompt(session, time)
      await runs.readCutOffs(project, true)
      const report = { ...message, from: { ...message.from, person: false }, body: `reply ${await code(first)} Yes` }
      const framed = typedMessages([report])
      expect(runs.deliver(session, framed, [report])).toBe(true)
      await chat(framed)
      runs.received(token, [{ ...message, answerItem: undefined }, { ...message, to: { project: true } }, report])
      await chat(`supersede ${await code(second)} ${await code(first)}`)
      expect((await pending()).map(row => row.id).sort()).toEqual([item(first), item(second)].sort())
    },
    async both() {
      expect(first).not.toBe(second)
      for (const row of await pending()) expect(row.question?.choices).toEqual(['Yes', 'No'])
      expect((await pending()).map(row => row.id).sort()).toEqual([item(first), item(second)].sort())
    },
    async inbox() {
      time += 60_000
      expect(runs.deliver(session, typedMessages([message]), [message])).toBe(true)
      flushRecord()
      runs = make()
      runs.know(project)
    },
    async restored() {
      runs.received(token, [message])
      expect((await pending()).map(row => row.id)).toEqual([item(second)])
      expect((await pending())[0]?.question?.choices).toEqual(['Yes', 'No'])
    },
    async reply() {
      // The session has outlived its server. Exercise the actual shell hook, HTTP payload and door.
      rememberPlaced(token, project)
      const bodies: string[] = []
      const replies: string[] = []
      const server = Bun.serve({
        hostname: '127.0.0.1', port: 0,
        async fetch(request) {
          const url = new URL(request.url)
          const body = await request.text()
          bodies.push(body)
          const reply = await answer(request.method, url.pathname, url.searchParams, body ? JSON.parse(body) : null, request.headers.get('x-module-ticket'))
          const text = reply?.raw ? String(reply.raw.bytes) : null
          if (text) replies.push(text)
          return new Response(text, { status: reply?.status ?? 404 })
        },
      })
      try {
        const hook = join(project, 'context.sh')
        copyFileSync(join(import.meta.dir, '..', 'context.sh'), hook)
        mkdirSync(join(project, 'kehikot'))
        writeFileSync(join(project, 'kehikot', 'token'), token)
        writeFileSync(join(project, 'kehikot', 'origin'), `http://127.0.0.1:${server.port}`)
        for (const prompt of ['Do something else', 'reply tomorrow please', `reply ${await code(second)} No`]) {
          const input = JSON.stringify({ conversationId: session, lastUserInput: prompt, cwd: project, transcript_path: 'private' })
          const proc = Bun.spawn(['/bin/sh', hook, 'PreInvocation'], { stdin: new Blob([input]) })
          expect(await proc.exited).toBe(0)
        }
        expect(bodies[0]).toBe('')
        expect(bodies[1]).toBe('')
        expect(JSON.parse(bodies[2]!)).toEqual({ conversationId: session, prompt: `reply ${second.slice(0, 8)} No` })
        expect(replies.at(-1)).toContain('Proceed?')
      } finally {
        server.stop(true)
      }
    },
    async answered() {
      expect(await pending()).toHaveLength(0)
      const closed = (await runs.inboxOf(project)).filter(row => row.id.includes(':decision:'))
      expect(closed.map(row => row.id).sort()).toEqual([item(first), item(second)].sort())
      for (const row of closed) {
        expect(row.state).toBe('done')
        expect(row.session).toBe(session)
        expect(row.question).toBeUndefined()
        expect(row.detail).toBe('answered')
      }
      expect(history().map(one => one.closed)).toEqual([{ kind: 'answered', at: time, answer: 'Yes' }, { kind: 'answered', at: expect.any(Number), answer: 'No' }])
    },
    async expire() {
      time += 25 * 60 * 60 * 1000
      flushRecord()
      runs = make()
      const rows = await runs.inboxOf(project)
      expect(rows.filter(row => row.id.includes(':decision:'))).toHaveLength(0)
      expect(history().map(one => one.closed?.kind)).toEqual(['answered', 'answered'])
    },
    async retire() {
      await chat(`supersede ${await code(first)} ${await code(second)}`)
      await chat(`cancel ${await code(second)}`)
    },
    retired() {
      expect(history().map(one => one.closed)).toEqual([{ kind: 'superseded', at: time, by: second, confirmed: true }, { kind: 'cancelled', at: time }])
    },
  }
}

export const decisionSteps = defineSteps<AntigravityWorld>(step => {
  const cases = new WeakMap<AntigravityWorld, Awaited<ReturnType<typeof questions>>>()
  step('Antigravity has asked the same question twice', async w => { cases.set(w, await questions(w)) })
  step('I answer a third question by choosing a saved Inbox option after restart', w => cases.get(w)!.adopted())
  step('I start another task and a report wakes the session', w => cases.get(w)!.unrelated())
  step('both questions still need me', w => cases.get(w)!.both())
  step('I answer the first question from the Inbox', w => cases.get(w)!.inbox())
  step('only the second question needs me after restart', w => cases.get(w)!.restored())
  step('I reply to the second question by code in chat', w => cases.get(w)!.reply())
  step('both answers are recorded against their own questions', w => cases.get(w)!.answered())
  step('neither question reopens when its closure notice expires', w => cases.get(w)!.expire())
  step('I confirm the second question replaces the first and cancel the second', w => cases.get(w)!.retire())
  step('the record shows the replacement and cancellation', w => cases.get(w)!.retired())
})
