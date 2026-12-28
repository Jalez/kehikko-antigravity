import { recordIgnore, recordStorage, strictRecord } from 'kehikot-agent-kit/record/storage'
import { refusedFolders } from './folders.ts'
import { DEFAULTS, settingsOf } from './settings.ts'
import { ID } from './manifest.ts'
import { tidy, empty } from './recordModel.ts'

export const IGNORE = recordIgnore('Antigravity', `(the CLI's own folder, ~/.gemini/antigravity-cli), so the list means
# little anywhere else, and it holds each conversation's title.`)

export const { readPlaces, readSettings, readRefusedFolders, writeSettings, flushRecord, recordParses, change, projectRoot } = recordStorage({
  strict: strictRecord('Antigravity'),
  ID, IGNORE, empty, tidy, DEFAULTS, settingsOf, refusedFolders,
})
