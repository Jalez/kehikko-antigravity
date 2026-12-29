import { hostVouches } from 'kehikot-module-protocol/serve'
import { dispatch, hereDoor, deleteOther, projectSettings } from 'kehikot-agent-kit/serve/dispatch'
import { saidVars } from './posting.ts'
import { SETTINGS, SETTINGS_FILE, settingIssue } from './settings.ts'
import { TICKET, theRuns } from './live.ts'
import { DELIVER_PATH, ID, VERSION } from './manifest.ts'
import { isKehikkoKey, readPlaceKey } from './place.ts'
import { PROGRAM } from './program.ts'
import { PLACE_TOKEN, WHERE, assign, detach, rename, projectRoot, readSettings, rekey, writeSettings } from './record.ts'
import { here } from './here.ts'
import { skillAt } from './skills.ts'
import { hostCheck, ok, bad, STATUS_SAID } from './doorProtocol.ts'
import { mcp } from './sessionTools.ts'
import { listing } from './sessionListing.ts'
import { deletePort } from './sessionDeletion.ts'
export { type Row, type Listing, contextSaid, runOf, ordered, listing, lookedIn } from './sessionListing.ts'
export { MANIFEST, servingAt, ours, MOST_READ, hostCheck, ADOPT, BUILD, SaidLast } from './doorProtocol.ts'
export { deletePort } from './sessionDeletion.ts'
export { TICKET }

const { settings, save } = projectSettings({
  ID, TICKET, SETTINGS, SETTINGS_FILE, projectRoot, hostCheck, readSettings, writeSettings, settingIssue, theRuns,
  vouch: (pass, about) => hostVouches(pass, about, { env: process.env }),
  empty: 'say which setting changes: resumeCutOff, model, effort, mode or folders',
})

export const { answer, stream } = dispatch({
  ID, VERSION, WHERE, TICKET, PLACE_TOKEN, DELIVER_PATH, settings, skillAt, mcp,
  theRuns, saidVars, listing, isKehikkoKey, rekey, readSettings, projectRoot,
  isId: id => PROGRAM.isId(id), readPlaceKey, assign, detach, rename,
  validateReplacement: true, refreshOnDetach: true,
  deleteConversation: deleteOther(deletePort),

  here: hereDoor({ program: PROGRAM, here, theRuns, hostCheck, folder: true }),

  state({ session, ticket, event, thread, agent, body }) {
    return theRuns().heard(session, ticket, event, thread, agent, event === 'AskUser' ? body : undefined)
  },

  async context(query, body, ticket) {
    const session = (query.get('session') ?? '').slice(0, 64)
    const prompt = body?.conversationId === session && typeof body.prompt === 'string' ? body.prompt : undefined
    return theRuns().context(query.get('event') ?? '', session, ticket, prompt)
  },

  deliver: async (_project, knock) => (await theRuns().delivery?.tick(knock.sessions)) ?? 0,

  async programDoor(method, path, query, _body, ticket) {
    if (path === '/api/status') {
      if (method !== 'POST') return bad('this door takes POST', 405)
      const session = query.get('session') ?? ''
      /* status.sh says what it sees at every draw and keeps nothing on disk: the same report again, from
         the same session with the same secret, is nothing new and is not handed on. */
      const report = `${ticket ?? ''}\n${query}`
      if (STATUS_SAID.again(session, report)) return { status: 204, body: null }
      const took = theRuns().statused(session, ticket, query)
      STATUS_SAID.heard(session, report, took)
      return took ? { status: 204, body: null } : bad('that is not a running session’s own report', 403)
    }
    return null
  },

  async pageDoor(method, path, query, body, ticket) {
    if (path === '/api/task' && method === 'GET') {
      const target = theRuns().taskTarget((query.get('session') ?? '').slice(0, 64), query.get('projectPath') || null)
      if (!target) return bad('This computer has no Antigravity conversation by that id that Kehikot knows of.', 404)
      return ok({ ok: true, ...target })
    }
    return save(method, path, query, body, ticket)
  },
})
