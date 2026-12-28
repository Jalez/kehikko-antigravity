import { commandWords } from 'kehikot-agent-kit/page/footer'
import { sessionFooter, type FooterState as State } from 'kehikot-agent-kit/page/footer'
import { contextWords, costSaid, tokensSaid, type Context } from '../../meter.ts'
import { HERE_COMMAND, NONE_CONNECTED, STARTED_HERE } from './conversations.ts'
import { MARKS } from './places.ts'

export { FOOT, SAID_MS, WORKING, STATE_WORDS, clip, contextLevel } from 'kehikot-agent-kit/page/footer'
export type FooterState = State<Context>
export const { COMPACT_MEANS, CLEAR_MEANS } = commandWords('Antigravity')

export const { footerWords, footerItems, sessionItem } = sessionFooter<Context>({
  program: 'Antigravity', runs: 'Antigravity', compactMeans: COMPACT_MEANS, clearMeans: CLEAR_MEANS,
  hereCommand: HERE_COMMAND, noneConnected: NONE_CONNECTED, startedHere: STARTED_HERE,
  meterWarning: context => context.soon ? `${contextWords(context).percent} — filling up` : null,
  marks: MARKS, contextWords, tokensSaid, costSaid,
})
