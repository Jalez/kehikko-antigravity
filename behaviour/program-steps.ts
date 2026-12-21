import { expect } from 'bun:test'
import { defineSteps } from 'kehikot-agent-kit/behaviour/gherkin'

import { placeKey } from '../place.ts'
import { assign, disconnect, isDetached, ownOf, readPlaces } from '../record.ts'
import type { AntigravityWorld } from './world.ts'
import { rows } from '../dev/rows.ts'
import { PROGRAM, agentModes, oscEvents } from '../program.ts'
import { skillsText } from '../skills.ts'

// CLI arguments and host controls are observable without opening an account.
export class ProgramWorld {
  id = ''
  args: string[] = []
  events: string[] = []
  controls: (typeof rows)[number] = rows[0]!
  text = ''
  async end() {
    this.events.length = 0
    this.args.length = 0
  }
}

const launchSteps = defineSteps<ProgramWorld>(step => {
  // Start and resume the selected conversation
  step("a new Antigravity conversation", w => {
    w.id = PROGRAM.newId()
    expect(PROGRAM.isId(w.id)).toBe(true)
  })
  step("I start Auth", w => {
    w.args = PROGRAM.fresh(w.id, 'Auth', 'Fix login')
  })
  step("the initial launch uses the Antigravity start arguments", w => {
    expect(w.args).toEqual(['-i', 'Fix login'])
  })
  step("I reopen the recorded conversation", w => {
    w.args = PROGRAM.resume(w.id, 'Auth')
  })
  step("the launch selects its exact session", w => {
    expect(w.args).toEqual(['--conversation', w.id])
  })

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

  // Read the invocation rule for a manual skill
  step("a module offers a manual skill", w => {
    w.text = 'show-plan'
  })
  step("the session notes list it", w => {
    w.text = skillsText([{ name: w.text, description: 'Read the plan', implicit: false, state: 'callable', by: 'Plans', module: 'plans' }])!
  })
  step("I see the command and who may invoke it", w => {
    expect(w.text).toContain('/show-plan')
    expect(w.text).toContain('Read the plan Only when the person types it.')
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

const menuSteps = defineSteps<ProgramWorld>(step => {
  // Choose another conversation and control context
  step("the introduction is open beside a build conversation", w => {
    w.controls = rows[0]!
  })
  step("I inspect the conversation menu", w => {
    const menu = w.controls.header.find(item => item.id === 'conversation')
    if (menu?.kind !== 'switch') throw Error('Missing chooser')
    w.args = menu.options.map(option => option.label)
  })
  step("I can switch, start or disconnect and inspect the notes", w => {
    expect(w.args).toEqual(['Write the intro', 'Fix the build', 'New conversation', 'Disconnect this conversation'])
    expect(w.controls.header).toContainEqual(expect.objectContaining({ id: 'told' }))
  })
  step("I can compact while clearing requires confirmation", w => {
    expect(w.controls.footer).toContainEqual(expect.objectContaining({ id: 'compact' }))
    expect(w.controls.footer).toContainEqual(expect.objectContaining({ id: 'clear', confirm: true }))
  })

  // Connect an unplaced conversation
  step("a new conversation, not connected yet", w => {
    w.controls = rows.find(row => row.name === 'a new conversation, not connected yet')!
  })
  step("I inspect the footer", w => {
    w.args = w.controls.footer.map(item => item.id)
  })
  step("the footer offers copy-here", w => {
    expect(w.controls.footer.find(item => item.id === 'copy-here')).toMatchObject({ copy: { plain: '/kehikot-here' } })
  })

  // Recover after the project moves
  step("the session ended, its folder renamed", w => {
    w.controls = rows.find(row => row.name === 'the session ended, its folder renamed')!
  })
  step("the footer offers restart-moved and dismiss-moved and resume", w => {
    expect(w.args).toEqual(expect.arrayContaining(["restart-moved", "dismiss-moved", "resume"]))
  })

  // Inspect a failed installation and retry
  step("nothing connected, the program missing", w => {
    w.controls = rows.find(row => row.name === 'nothing connected, the program missing')!
  })
  step("the footer offers install-log and try-again", w => {
    expect(w.args).toEqual(expect.arrayContaining(["install-log", "try-again"]))
  })
})

export const programSteps = [...launchSteps, ...menuSteps]

const auth = { epic: 'auth', parts: [], kehikko: { key: 'k1a2b3c4' }, kehikkoName: 'Development' }

function record(project: string) {
  const result = readPlaces(project)
  if (!result.ok) throw Error(result.error)
  return result.value
}

export const connectionSteps = defineSteps<AntigravityWorld>(step => {
  step('I disconnect the own conversation in Auth', w => {
    const id = ownOf(record(w.project), placeKey(auth))
    if (!id) throw Error('Auth has no conversation')
    const result = disconnect(w.project, id)
    if (!result.ok) throw Error(result.error)
  })
  step('Auth has no owner and the disconnected session is kept', w => {
    const places = record(w.project)
    expect(ownOf(places, placeKey(auth))).toBeNull()
    expect(Object.keys(places.sessions).filter(id => isDetached(places, id))).toHaveLength(1)
  })
  step('I reconnect the detached session as the own conversation', w => {
    const places = record(w.project)
    const id = Object.keys(places.sessions).find(id => isDetached(places, id))
    if (!id) throw Error('Missing detached conversation')
    const result = assign(w.project, auth, id, { own: true })
    if (!result.ok) throw Error(result.error)
    expect(isDetached(result.value, id)).toBe(false)
  })
})
