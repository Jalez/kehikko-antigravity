import { useHost } from 'kehikot-module-protocol/client/react'
import { taskTarget } from 'kehikot-agent-kit/page/terminal-view'
import { useTaskHost } from 'kehikot-agent-kit/page/session-app'
import { useEffect, useState } from 'react'
import { sessionOf } from 'kehikot-agent-kit/page/session-view'

import { ID } from '../../ids.ts'
import type { Kehikko } from '../../place.ts'
import { TerminalView } from './terminal-view.tsx'

/**
 * The page for ONE conversation (`agent.tasks`' view, protocol 2.88.0): `/app?session=<id>`, which a
 * host frames in a dialog of its own while a task it started runs — without the greeting a container
 * gets. So nothing here waits for a host: the server says where the conversation is (`/api/task`,
 * with the page's ticket), and its terminal is opened at that place, the place it is filed under, so
 * opening it files it nowhere new (`remember` in live.ts).
 *
 * Protocol 2.121.0: the host also frames it in its Spaces Map's side panel, for ANY conversation this module keeps, and
 * greets it there. The greeting's project is looked in first (a conversation filed at no place is found too), its
 * theme is used, and `kehikot.opened` with `go` is landed on once the conversation is on screen (`onOpenedLand`,
 * `landOn` through the terminal), or said why not. Nothing is typed. Without a greeting it is drawn as before.
 */

/** The conversation this page is for, from its address; null for the ordinary page. */
export function taskSession(search: string = typeof location === 'undefined' ? '' : location.search): string | null {
  return sessionOf(search, (id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id))
}


/** Where the server says the conversation is (`taskTarget` in live.ts). */
export interface TaskTarget {
  projectPath: string
  projectId: string | null
  place: { epic: string | null; parts: string[]; kehikko: Kehikko | null; kehikkoName?: string }
}

const darkNow = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches

export function TaskApp({ session, find }: { session: string; find: (session: string, projectPath?: string | null) => Promise<TaskTarget> }) {
  const [target, setTarget] = useState<TaskTarget | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [own] = useState<'light' | 'dark'>(() => (darkNow() ? 'dark' : 'light'))
  const { host, lander } = useTaskHost(useHost, ID, session)
  /* The host's theme once it greets; before that (a frame with no greeting) the person's own setting, as ever. */
  const theme = host.context ? host.theme : own
  const projectPath = host.projectPath ?? null
  useEffect(() => {
    let gone = false
    find(session, projectPath).then(
      (found) => !gone && setTarget(found),
      (error: unknown) => !gone && setFailed(error instanceof Error ? error.message : String(error)),
    )
    return () => {
      gone = true
    }
  }, [session, find, projectPath])

  if (failed) return <div className="flex h-full items-center justify-center p-4 text-sm text-muted-foreground" data-task-failed>{failed}</div>
  if (!target) return <div className="h-full" data-task-waiting />
  return (
    <div className="h-full w-full" data-task={session}>
      <TerminalView
        theme={theme}
        target={taskTarget(target, session)}
        shown
        lander={lander}
        onDrawn={host.ready}
      />
    </div>
  )
}
