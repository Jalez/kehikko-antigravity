import { retainedRecord, sessionDeletion } from 'kehikot-agent-kit/serve/session-deletion'
import { existsSync } from 'node:fs'
import { type DeletePort } from 'kehikot-agent-kit/serve/delete-extra'
import { theRuns } from './live.ts'
import { PROGRAM, brainDir, recordFile } from './program.ts'
import { disconnect, ownOf, readPlaces, sessionsAt } from './record.ts'

/**
 * What Delete needs of this module: the record, what is running, and Antigravity's own record of the conversation.
 * Nothing this module documents of the `agy` command line deletes or archives a conversation by id, so the
 * conversation's folder (`brain/<id>/`) is left where it is, and said.
 */
export function deletePort(): DeletePort {
  return sessionDeletion({
    program: 'Antigravity',
    readPlaces, sessionsAt, ownOf,
    find: id => theRuns().find(id),
    sessions: (path, ids) => PROGRAM.sessions(path, ids),
    disconnect,
    savedTitle: one => one.label,
    ...retainedRecord(async (projectPath, id) => {
      const file = await recordFile(projectPath, id)
      return file ? [file] : existsSync(brainDir(id)) ? [brainDir(id)] : []
    }),
  })
}
