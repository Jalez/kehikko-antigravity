# Antigravity — notes for agents

A Kehikot module: a terminal holding the Antigravity CLI (`agy`) session that belongs to a place
(project, space, kehikko). The sibling of the Codex and Claude modules: the same record,
page and doors, with `program.ts` answering for `agy`. README.md says what it does, what the CLI can
and cannot do, and what is documented but not measured.

## Behaviour is tested end to end

- What the module does is tested by end-to-end scenarios against the real module, and by the protocol's
  shared `agent-conformance.feature` (its steps are the protocol's, given this module's door in `behaviour/conformance.ts`).
  The scenarios are hand-written Gherkin in `behaviour/*.feature`,
  bound to step definitions (the agent kit's shared steps, and this module's own) and run by
  `behaviour/features.test.ts` in the world of `behaviour/world.ts`. A sentence with no definition, or a definition
  no feature uses, fails. There are no unit or integration tests: new behaviour
  comes with its scenario.
- `test/` holds only the stand-in the scenarios run (`test/stand-in/agy`), the shared preload
  (`test/setup.ts`), and checks of the checkout: rows, the agent kit's pin.

## The rules

- **Nothing in `~/.gemini` is written.** Everything a session is given is in its own folder
  (`sessionKit` in skills.ts), passed as `--add-dir`, and its status line as `--settings <file>`:
  hooks, doors, skills, status line. Never `~/.gemini/config/*`, never
  `--dangerously-skip-permissions`, never a sandbox flag of our own choosing.
- **`--mode auto` only where the person chose it, for runs Kehikot starts for a space.**
  "Permission mode for runs that spaces start" (`spaceRunMode`, person-only) gives a conversation
  started through `agent.tasks` (`task: true` in the record) `--mode auto` (the default; it turns
  the CLI's sandbox on) or `--mode accept-edits`, at every start and resume, only when the copy's
  help lists the mode (`agentModes`). A conversation the person opens never gets it; a read-only
  (`prepare`) run keeps `--mode plan --sandbox`, which wins.
- **A session's state is told, never read off the screen**: hooks (`tell.sh`), OSC 7501 reports on
  the pty (`oscEvents`), and the status line (`status.sh`). Each only says a state word and the
  conversation id; nothing a person wrote is read.
  Where a session is (`run.status`, what Compact, Clear and the message waker wait on) is said by
  OSC 7501 and the status line, `idle` before any turn included; the process list says none and
  never erases it. `agy` has no command listing running sessions with a status (README, "Verified
  against agy 1.4.12").
- **The transcript's format is not documented.** Never parse it; only its existence and time.
- **Project data** lives only in `<project>/.kehikot/antigravity/` (`record.ts`).
- **Tests never reach the real machine or the real CLI**: `test/setup.ts` points HOME, the registry
  and PATH at scratch; `test/stand-in/agy` imitates the CLI as documented.
- **Never a browser on this Mac.**

## Releasing

Kehikot installs and updates this module from its GitHub releases. Nobody tags by hand: merging the
version bump is the release.

1. Bump `version` in `package.json` (semver). It is the only place the version is written.
2. Write `notes/<version>.md`: what a person notices (see `notes/README.md`).
3. Open a PR with both; merge it.
4. On that push to `main`, `.github/workflows/release.yml` (the shared `module-release.yml` in
   Jalez/kehikko-desktop) tags `v<version>`, checks the notes, typechecks and tests, then publishes
   the release "Antigravity <version>".

## Ready-built

`run.sh` serves the built page (`serve.ts`) when `dist/.kehikot-built` names the commit checked out,
and Vite otherwise. `bun run build` makes it; a host runs that at install and update.
