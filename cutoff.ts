/**
 * What a conversation's own record says about how it ended: whether its last turn was still under
 * way, and whether the person has moved on since something was said about it.
 *
 * ## What the Antigravity CLI's record does not say, here
 *
 * The CLI writes a transcript (`brain/<id>/.system_generated/logs/transcript.jsonl`), but its rows
 * are not documented, and this module was built without reading anybody's. So nothing in it is
 * parsed: a turn a restart cut off is known by the record's own `working` mark, which this module
 * keeps while it sees the session work (`markWorking` in live.ts) — `midTurn` finds nothing, and a
 * person moving on is known only by opening the conversation (`movedOn` finds nothing). The CLI's
 * background tasks end with its process and nothing about them is said, so `cutOffs` finds none.
 */

export { type CutKind, type CutOff, PERSON_FRAME, SUMMARY_CHARS, cutOffs, movedOn, lastPrompt, midTurn, cutOffWords } from 'kehikot-agent-kit/record/cutoff'
