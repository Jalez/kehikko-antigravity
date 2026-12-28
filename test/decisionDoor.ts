import { decisionDoor as listen } from 'kehikot-agent-kit/behaviour/decision-steps'
import { answer } from '../doors.ts'

export function decisionDoor() {
  return listen(answer, options => Bun.serve(options))
}
