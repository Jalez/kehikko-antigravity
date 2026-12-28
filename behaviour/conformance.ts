import { fixtureModule } from './repositories.ts'
import { resumeSession, hookServer, hookRequest, taskDoor, conformanceFixture } from 'kehikot-agent-kit/behaviour/conformance'
import { afterAll, beforeAll } from 'bun:test'
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

import { agentConformanceSteps } from 'kehikot-module-protocol/testing'

import { ADOPT, answer } from '../doors.ts'
import { ROUTES } from '../adopt.ts'
import { theRuns } from '../live.ts'

/**
 * The shared agent-module conformance (protocol 2.96.0): messaging is the host's, and this module
 * proves which conversation is calling, delivers, and places a conversation started outside Kehikot
 * (`/kehikot-here`) with a key it can message with.
 */

const fixture = conformanceFixture<string[]>({
  prefix: 'kehikko-antigravity-conformance-', executable: 'agy', source: join(import.meta.dir, '..', 'test', 'stand-in'),
  tmpdir, mkdtempSync, realpathSync, existsSync, readFileSync, rmSync, live: theRuns,
  runtime: Bun.fileURLToPath(import.meta.resolve('kehikot-agent-kit/behaviour/stand-in')), env: process.env, delimiter, join, chmodSync, copyFileSync,
})

/**
 * Protocol 2.99.0, the END-TO-END proof of `agent.tasks` with no fake provider on this module's side:
 * the host's request goes through this module's real door (the vouch round trip to the stand-in host,
 * the body, the start), the real `Runs` and the real program.ts, which runs the stand-in agy
 * (test/stand-in) taking 20 s to boot. `start` must answer within a second, accepting; a stand-in that
 * fails must reach the host as `tasks.report` failed, with why; one that boots as started.
 */

/** Held to reading, by Antigravity's own measure: plan mode as the last mode given, and its sandbox. */
function heldToReading(args: readonly string[]): boolean {
  const mode = args.findLastIndex((one) => one === '--mode')
  return mode >= 0 && args[mode + 1] === 'plan' && args.includes('--sandbox')
}


const resumed = resumeSession(theRuns, ms => Bun.sleep(ms))

/** A request from the host to `start`, through this module's real door. */
const startThroughTheDoor = taskDoor(ROUTES.start, (request, url) => ADOPT(request, { url } as never))


/**
 * The shared conformance's steps (`agent-conformance.feature`, protocol 2.200.0), with the options this module's
 * conformance test passed `expectAgentConformance`. Nothing is made until the first scenario needs it.
 */
export const conformanceSteps = agentConformanceSteps(async () => {
  const { tasks, ...options } = fixture.options({
    ...fixtureModule.conformance,
    start: startThroughTheDoor, resume: resumed, heldToReading,
  })
  return { ...options, tasks }
})

/** What the conformance's run needs around it: the folders it made go, and this module's doors on a port (when it has any). */
export function conformanceHooks(): void {
  afterAll(fixture.cleanup)
  hookServer(beforeAll, afterAll, () => createServer(hookRequest(answer)), theRuns)
}
