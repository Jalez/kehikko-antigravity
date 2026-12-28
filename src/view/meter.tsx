import { inUse, contextLine, compactionRow, requestRows } from 'kehikot-agent-kit/page/context-line'
export { ARMED_MS, type Command } from 'kehikot-agent-kit/page/context-controls'
import { contextWords, costSaid, percentOf, tokensSaid, type Context } from '../../meter.ts'
import { CLEAR_MEANS, COMPACT_MEANS } from './footer.ts'
import { Button } from '@/components/ui/button'

export const CLEAR_ARMED = 'Clear starts this session over as a new conversation. This one is kept: reopen it from the View menu or with /resume. Press Clear again to clear.'
export const NO_SPLIT = 'How the window splits into instructions, tools and messages is not said: the CLI’s status line carries totals.'

const number = (value: number) => value.toLocaleString('en-US')

function describe(context: Context) {
  const words = contextWords(context)
  const rows: [string, string][] = [
    ['In use', inUse(context, words.percent, 'nothing sent yet')],
    ['Window', `${number(context.window)} tokens — ${context.windowSure ? 'as Antigravity itself said: the model’s window less the room Antigravity keeps' : 'not said yet'}`],
    ['Compacts', `by itself, at a point the CLI does not say. This line says “filling up” from ${number(context.warnAt)} (${percentOf(context.warnAt, context.window)}%)`],
  ]
  rows.push(...requestRows(context, 'Last request', 'none since the last compaction: the figure is what it compacted to'))
  rows.push(['Cost', context.cost ? costSaid(context.cost.usd) : 'not reported: Antigravity writes tokens, not money'])
  rows.push(compactionRow(context.compacted, tokensSaid, 'not known: the CLI’s status line does not say'))
  return rows
}

export const ContextLine = contextLine<Context>({
  Button, program: 'Antigravity', empty: 'Nothing has been sent in this conversation yet: Antigravity counts the window from its first request.',
  tick: context => context.warnAt,
  describe, percentOf, contextWords, tokensSaid, costSaid, CLEAR_ARMED, NO_SPLIT, COMPACT_MEANS, CLEAR_MEANS,
})
