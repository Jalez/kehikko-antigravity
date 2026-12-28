import { doorProtocol } from 'kehikot-agent-kit/serve/dispatch'
import { establishBuild } from 'kehikot-module-protocol/serve'
import { theRuns } from './live.ts'
import { MANIFEST as DECLARED, VERSION } from './manifest.ts'
import { PROGRAM } from './program.ts'
import { adoptDoor } from './adopt.ts'
import { isSkillPath, serveFrom, skillDeclarations } from './skills.ts'
import { FOLDERED } from './sessionListing.ts'

export const { MANIFEST, servingAt, ours, MOST_READ, hostCheck, ok, bad } =
  doorProtocol(DECLARED, { serveFrom, skillDeclarations, isSkillPath })

/**
 * The routes only the HOST calls (protocol 2.88.0, adopt.ts): `conversations.finder`'s find and bring,
 * and `agent.tasks`' start. Asked before the doors (`before` in serve.ts, `beforeDoors` in
 * vite.config.ts), because they are held to the request's headers (`vouchHost`).
 */
export const ADOPT = adoptDoor(() => {
  const runs = theRuns()
  const held = (project: string, session: string) => {
    const run = runs.find(session)
    return Boolean(run && !run.ended && run.projectPath === project)
  }
  return {
    program: FOLDERED,
    running: async () => {
      const ids = new Set(runs.sessions().filter((run) => !run.ended).map((run) => run.settled ?? run.id))
      const found = PROGRAM.find()
      if (found.file && (await PROGRAM.supports(found.file)).lists) {
        const listed = await PROGRAM.active(found.file)
        if (listed.known) for (const one of listed.active) ids.add(one.session)
      }
      return ids
    },
    holding: (project, session, place) => held(project, session) && runs.holding(session, place),
    runsIn: held,
    sessionOf: (asked) => runs.sessionOf(asked),
    told: (project, assigned) => runs.told(project, assigned),
    task: (project, place, brief, title, id, step, prepare, folder, placeless) => runs.task(project, place, brief, title, undefined, id, step, prepare, folder, placeless),
    stop: (session) => runs.stopTask(session),
  }
})

/** What this process is built from, said in the manifest, at `/healthz`, in the page and on every answer. */
export const BUILD = establishBuild({ version: VERSION, dir: import.meta.dirname })

/**
 * The last report each session's status line made that was taken (`/api/status`), by session, so the same
 * report again is told from news in memory and never from a file. The oldest is forgotten first.
 */
export class SaidLast {
  private readonly said = new Map<string, string>()
  constructor(private readonly most = 512) {}
  /** Whether `report` is what `session` said last and was taken. */
  again(session: string, report: string): boolean {
    return this.said.get(session) === report
  }
  /** What `session` said, taken or not: only a report taken is remembered. */
  heard(session: string, report: string, took: boolean): void {
    this.said.delete(session)
    if (took) this.said.set(session, report)
    while (this.said.size > this.most) this.said.delete(this.said.keys().next().value!)
  }
}
export const STATUS_SAID = new SaidLast()
