import { restartMarker } from 'kehikot-agent-kit/record/restart-marker'

export { stableAddress, writeKeptGuards, readKeptGuards } from 'kehikot-agent-kit/record/restart-marker'

/**
 * A session that outlived a restart of Kehikot (or of this module) and the tools it lost.
 *
 * When Kehikot restarts, the host and every module go away for a while. A session that keeps
 * running — a background one, or one opened in a terminal — has its MCP servers drop. Its CLI tries
 * to reconnect them for a short while (Claude Code: five tries over about half a minute) and then
 * gives up: the tools are gone until the person reconnects them, and an agent that no longer sees
 * the work queue's tool tends to run the heavy command itself. So at the session's first prompt after
 * this module started again, it is told once (`restartNote` in workQueue.ts): the tools may be gone,
 * the shell path that does the same — the run line of the work queue the host names, when there is
 * one — and how the person brings them back where the CLI has a way.
 *
 * "Since its last prompt" is a marker beside what the session was told (`restartedSince`): this
 * process's start, written at every prompt. Another start's marker means this module restarted in
 * between, and so its door, and Kehikot's, were away.
 */
export const { BOOT, restartedSince } = restartMarker()
