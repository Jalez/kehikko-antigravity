import { manualSkillSteps, sessionStepsFor, ProgramScenario, connectionStepsFor, menuStepsFor } from 'kehikot-agent-kit/behaviour/program-steps'
import { expect } from 'bun:test'
import { defineSteps } from 'kehikot-agent-kit/behaviour/gherkin'

import { placeKey } from '../place.ts'
import { assign, disconnect, isDetached, ownOf, readPlaces } from '../record.ts'
import { rows } from '../dev/rows.ts'
import { PROGRAM, agentModes, oscEvents } from '../program.ts'
import { skillsText } from '../skills.ts'

// CLI arguments and host controls are observable without opening an account.
export class ProgramWorld extends ProgramScenario<(typeof rows)[number]> {
  constructor() { super(rows[0]!) }
}

const startSteps = sessionStepsFor(expect, 'Antigravity', PROGRAM,
  id => PROGRAM.fresh(id, 'Auth', 'Fix login'),
  () => ['-i', 'Fix login'], id => ['--conversation', id],
)

const launchSteps = defineSteps<ProgramWorld>(step => {
  // Prepare without changing the project
  step("the host requests a read-only launch", w => {
    w.args = PROGRAM.readOnly!()
  })
  step("the launch uses the Antigravity read-only controls", w => {
    expect(w.args).toEqual(['--mode', 'plan', '--sandbox'])
  })

  // Follow the turn through a request for help
  step("Antigravity reports activity, a request and the end of the turn", w => {
    w.events = oscEvents('\x1b]7501;state=working\x07\x1b]7501;state=blocked:id=child\x07\x1b]7501;state=blocked\x07\x1b]7501;state=done\x07').events
  })
  step("the conversation works, needs me and finishes in order", w => {
    expect(w.events.map(event => PROGRAM.signal(event))).toEqual(['working', 'needs-you', 'finished'])
  })

  // Use a supported space setting and fall back on older versions
  step("Antigravity advertises accept-edits", w => {
    w.text = '--mode (plan, auto, accept-edits)'
  })
  step("a space requests accept-edits", w => {
    w.args = PROGRAM.permits!('accept-edits', { modes: agentModes(w.text) })
  })
  step("the requested mode is passed", w => {
    expect(w.args).toEqual(["--mode", "accept-edits"])
  })
  step("an older copy advertises no modes", w => {
    w.text = 'usage'
  })
  step("the launch leaves the program default alone", w => {
    expect(w.args).toEqual([])
  })

  // Keep settings local to this session
  step("the session owns a workspace directory", w => {
    w.text = '/tmp/agy-task'
  })
  step("I launch with session settings", w => {
    w.args = PROGRAM.kitArgs(w.text, w.text + '/settings.json')
  })
  step("only the session directory and its settings are added", w => {
    expect(w.args).toEqual(['--add-dir', '/tmp/agy-task', '--settings', '/tmp/agy-task/settings.json'])
  })
})

const menuSteps = menuStepsFor(rows, '/kehikot-here', expect)

export const programSteps = [...startSteps, ...manualSkillSteps(expect, '/show-plan', skillsText), ...launchSteps, ...menuSteps]

export const connectionSteps = connectionStepsFor(expect, { readPlaces, ownOf, placeKey, disconnect, isDetached, assign })
