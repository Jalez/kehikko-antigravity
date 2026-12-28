/* The shared test preload (protocol 2.104.0): the running app's environment never reaches a test. */
import 'kehikot-module-protocol/testing/setup'
import { isolatedMachine } from 'kehikot-agent-kit/behaviour/module-checks'

import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * A machine of its own, for the run.
 *
 * Everything this module reads outside a project is pointed at a scratch
 * folder HERE, before any test file is imported, so that no test can read
 * somebody's real Antigravity conversations (`~/.gemini`), find their real
 * `agy`, or write a registration into their real host: the home folder, the
 * module registry and PATH are all the test's own. A test that wants an `agy`
 * puts the stand-in (`test/stand-in/agy`) on its PATH; the real CLI is never run.
 */
const SCRATCH = mkdtempSync(join(tmpdir(), 'kehikko-antigravity-test-'))
const HOME = join(SCRATCH, 'home')
/** Where the CLI would keep its conversations in this scratch home. */
const CONFIG = join(HOME, '.gemini', 'antigravity-cli')
mkdirSync(CONFIG, { recursive: true })
process.env.HOME = HOME
/* The Bun these tests run on, for the stand-in `agy` (test/stand-in/agy runs agy.ts with it). */
isolatedMachine(SCRATCH, process.env, join, mkdirSync, 'KEHIKOT_ANTIGRAVITY', process.execPath)
for (const name of ['ANTIGRAVITY_CONVERSATION_ID', 'ANTIGRAVITY_PROJECT_ID']) delete process.env[name]
