import { sessionClient, type SessionClient, resumeSettings, type ResumeSettings } from 'kehikot-agent-kit/page/session-client'
import { answered, ask } from 'kehikot-module-protocol/client'

import type { Listing } from '../doors.ts'
import type { ActivityRow, Metered, Notice, SessionsChanged, Stated } from '../live.ts'
import type { TaskTarget } from './view/task.tsx'

/**
 * This module's own `/api`, as the page calls it. `ask` carries the ticket —
 * on the read as well, since the read says what somebody has been working on
 * (see doors.ts) — and turns every failure into one sentence.
 */
/** What a conversation was told: the last full notes, and each change since (context.ts `Said`). */
export type { Told } from 'kehikot-agent-kit/page/told'

export interface Api extends SessionClient<Listing, ActivityRow, Metered, Notice, SessionsChanged, Stated>, ResumeSettings {
  task?(session: string, projectPath?: string | null): Promise<TaskTarget>
}

export const api: Api = {
  ...sessionClient<Listing, ActivityRow, Metered, Notice, SessionsChanged, Stated>(),
  async task(session, projectPath) {
    return answered(await ask<{ ok: true } & TaskTarget>('./api/task', { query: { session, ...(projectPath ? { projectPath } : {}) }, ticket: true }))
  },
  ...resumeSettings,
}
