import { adoption, agentManifest, conversationHelp, DELIVER_PATH, terminalGuidance } from 'kehikot-agent-kit/serve/module'
import pkg from './package.json'
import { SETTINGS } from './settings.ts'
import { EVENTS } from './events.ts'
import { ID, NOTICES } from './ids.ts'
import intro from './intro.json'

export { ID, NOTICES, DELIVER_PATH }
export const VERSION: string = pkg.version
export const PREFERRED_PORT = 8120
export const ADOPT_SENTENCE = adoption('/')
export const HELP = conversationHelp('Antigravity', '/')

export const MANIFEST = agentManifest({
  id: ID, version: VERSION, intro, notices: NOTICES, events: EVENTS, settings: SETTINGS, help: HELP,
  name: 'Antigravity', display: 'Antigravity', program: 'Antigravity CLI', icon: 'brand:googlegemini',
  summary: 'A terminal holding the Antigravity session that belongs to this space and this kehikko.',
  agentSays: 'The person\u2019s Antigravity CLI session for this place. Call `sessions` on kehikko-antigravity to see which sessions this kehikko keeps and whether one is working or waiting.',
  guidance: terminalGuidance('an Antigravity CLI'),
  agentSessions: { loadsSkills: true, installsSkills: true, skillPrefix: '/' },
  reads: 'Antigravity runs in plan mode and in its sandbox, on every start and resume; it cannot keep you from leaving plan mode in its own terminal; its Kehikot doors list it only tools that read.',
  delivery: { name: 'Antigravity CLI', program: 'Antigravity' },
  adopt: ADOPT_SENTENCE,
})
