import { sessionTools } from 'kehikot-agent-kit/serve/session-tools'
import { theRuns } from './live.ts'
import * as manifest from './manifest.ts'
import * as protocol from './doorProtocol.ts'
import { WHERE } from './record.ts'
import { view } from './sessionListing.ts'

export type { Rpc } from 'kehikot-agent-kit/serve/session-tools'
export const mcp = sessionTools(view, theRuns, manifest, protocol, WHERE, {
  messaging: { host: process.env.KEHIKOT_HOST, door: process.env.KEHIKOT_MESSAGE_DOOR },
  adopt: manifest.ADOPT_SENTENCE,
  guard: { scope: 'all', blocked: token => theRuns().switchedToken(token), message: 'Return to the original conversation before using its tools.' },
  details: '`runningElsewhere` is on a session an Antigravity process this module did not start holds open (a '
    + 'terminal, an editor, the Antigravity app): its person is asked before it is opened here. '
    + '`context`, when its transcript says it, is how full its context window is: `tokens` of `window` and '
    + '`percent`, as Antigravity itself counts them; about where Antigravity compacts it by itself and `compactsSoon` near '
    + 'there; the model; and how often it was `compacted`. Antigravity reports no cost. ',
})
