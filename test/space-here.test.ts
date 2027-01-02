import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'bun:test'
import { LEGACY_SPACE_HERE, SPACE_HERE } from 'kehikot-agent-kit/page/space-here'
import { skillPath, skillTextIssue } from 'kehikot-module-protocol'

import { MANIFEST } from '../doorProtocol.ts'
import { removeKit, sessionKit } from '../skills.ts'
import { skillAt } from '../skillTemplates.ts'

test('both connection commands advertise and serve this provider’s guarded transport', () => {
  expect(MANIFEST.declares?.skills?.map((skill) => skill.name)).toEqual([SPACE_HERE, LEGACY_SPACE_HERE])
  for (const name of [SPACE_HERE, LEGACY_SPACE_HERE]) {
    const served = skillAt(skillPath(name))
    expect(served?.name).toBe(name)
    expect(skillTextIssue(served!.text, name)).toBeNull()
    expect(served!.text).toContain('Only a person runs it, by typing /' + name)
    expect(served!.text).toContain('disconnect this conversation while keeping its history')
    if (name === SPACE_HERE) expect(served!.text).not.toContain('/kehikot-here')
    expect(served!.text).toContain('ANTIGRAVITY_CONVERSATION_ID')
  }
})

test('both commands are person-invoked in sessions', async () => {
  const base = mkdtempSync(join(tmpdir(), 'connection-skills-'))
  const kit = await sessionKit([], { base, personal: [] })
  try {
    expect(kit.skills.map((skill) => [skill.name, skill.implicit])).toEqual([
      [SPACE_HERE, false],
      [LEGACY_SPACE_HERE, false],
    ])
  } finally {
    removeKit(kit.dir)
    rmSync(base, { recursive: true, force: true })
  }
})
