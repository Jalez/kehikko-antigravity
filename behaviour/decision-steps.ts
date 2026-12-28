import { decisionDoor } from '../test/decisionDoor.ts'
import { checkContextHook, prepareContextHook, askForBranch, decisionLifecycle, decisionSession, openQuestions, contextQuestions, decisionTerminal, decisionStepsFor } from 'kehikot-agent-kit/behaviour/decision-steps'
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { answer } from '../doors.ts'
import { expect } from 'bun:test'
import { defineSteps } from 'kehikot-agent-kit/behaviour/gherkin'
import { Runs, headless, rememberPlaced } from '../live.ts'
import { ID } from '../manifest.ts'
import { PROGRAM } from '../program.ts'
import { born, flushRecord, readPlaces } from '../record.ts'
import type { AntigravityWorld } from './world.ts'

async function questions(w: AntigravityWorld) {
  const { session, project, history, clock, make, initial, live } = await openQuestions(
    decisionSession(w, expect, born, readPlaces), now => new Runs(decisionTerminal(PROGRAM, headless, now)),
  )
  let runs = initial
  const token = live.token!
  const signal = (event: string) => expect(runs.heard(live.id, live.secret, event, session)).toBe(true)
  const { lifecycle, unrelated, first, second, code, item, chat, pending } = contextQuestions({
    expect, module: ID, inbox: 'kehikot.inbox', project, session, token, history, clock, signal,
    event: 'PreInvocation', type: text => runs.type(live, text), current: () => live.decision!.id,
    runs: () => runs, restart() { flushRecord(); runs = make() },
    branch: () => askForBranch(token, project, rememberPlaced, answer),
  })
  return {
    ...decisionLifecycle({
      ...lifecycle,
      async checkSaved() { expect(await pending()).toHaveLength(3) },
    }),
    async unrelated() {
      await unrelated(true)
      await chat(`supersede ${await code(second)} ${await code(first)}`)
      expect((await pending()).map(row => row.id).sort()).toEqual([item(first), item(second)].sort())
    },
    async reply() {
      // The session has outlived its server. Exercise the actual shell hook, HTTP payload and door.
      rememberPlaced(token, project)
      const { hook, prepare } = prepareContextHook(project, token, join(import.meta.dir, '..', 'context.sh'), { join, copyFileSync, mkdirSync, writeFileSync })
      await checkContextHook(expect, decisionDoor(), {
        code: () => code(second),
        prepare,
        async invoke(prompt) {
          const input = JSON.stringify({ conversationId: session, lastUserInput: prompt, cwd: project, transcript_path: 'private' })
          const proc = Bun.spawn(['/bin/sh', hook, 'PreInvocation'], { stdin: new Blob([input]) })
          return proc.exited
        },
        expected: { conversationId: session, prompt: `reply ${second.slice(0, 8)} No` },
      })
    },
  }
}

export const decisionSteps = defineSteps<AntigravityWorld>(step => {
  const cases = new WeakMap<AntigravityWorld, Awaited<ReturnType<typeof questions>>>()
  step('Antigravity has asked the same question twice', async w => { cases.set(w, await questions(w)) })
  decisionStepsFor(step, cases)
})
