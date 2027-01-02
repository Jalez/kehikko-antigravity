---
name: kehikot-here
description: "Assign this Antigravity conversation to the kehikko on screen in Kehikot. Only a person runs it, by typing /kehikot-here (add \"own\" to make it that kehikko's own conversation, or \"kehikko: <key>\" to name one, or \"off\" to disconnect it from every kehikko)."
disable-model-invocation: true
---

The person typed `/kehikot-here` to assign THIS conversation to the kehikko they have on screen in Kehikot (or, with `off`, to disconnect it from every kehikko). SAY is the words they wrote after `/kehikot-here` — `own`, `kehikko: <key>`, both, `off`, or nothing.

1. Run this one command with your terminal tool, once. It talks to Kehikot's Antigravity module at 127.0.0.1 on this computer; if the terminal sandbox keeps it from connecting, ask the person to let it run outside the sandbox. Put SAY in place of `SAY`, inside the single quotes; leave the quotes empty when they wrote nothing. `$ANTIGRAVITY_CONVERSATION_ID` is this conversation's own id, which the Antigravity CLI sets for the commands it runs, and `$PWD` is the folder the command runs in: do not replace either. curl reads Kehikot's launch key from Kehikot's own key file into the request's header; it is never shown, and you never read or print that file.

   ```sh
   curl -s -m 5 --retry 4 --retry-connrefused --retry-delay 1 --retry-max-time 12 -w '\n[curl exit %{exitcode}: %{errormsg}; HTTP %{http_code}]\n' --variable 'kehikotKey@{{launchKey}}' --expand-header 'Authorization: Bearer {{kehikotKey:trim}}' -X POST -G --data-urlencode "session=$ANTIGRAVITY_CONVERSATION_ID" --data-urlencode "folder=$PWD" --data-urlencode 'say=SAY' {{origin}}/api/here || echo "[no answer from {{origin}}]"
   ```

2. If what it prints begins with "Kehikot:" and the report says HTTP 200, tell the person that answer, word for word, without the bracketed report, and stop. Do nothing else: the module has done what was asked, or said why not and what to type instead.
3. Otherwise the module is restarting, is not running, is older than this skill, or moved to another port. Run this one command, once, the same way: it asks the address the module registered. If what it prints begins with "Kehikot:" and its report says HTTP 200, tell the person that answer, word for word, without the bracketed report, and stop.

   ```sh
   curl -s -m 5 --retry 4 --retry-connrefused --retry-delay 1 --retry-max-time 12 -w '\n[curl exit %{exitcode}: %{errormsg}; HTTP %{http_code}; %{url_effective}]\n' --variable 'kehikotKey@{{launchKey}}' --expand-header 'Authorization: Bearer {{kehikotKey:trim}}' -X POST -G --data-urlencode "session=$ANTIGRAVITY_CONVERSATION_ID" --data-urlencode "folder=$PWD" --data-urlencode 'say=SAY' "$(sed -n 's/.*"url"[[:space:]]*:[[:space:]]*"\(http:\/\/127\.0\.0\.1:[0-9]*\)".*/\1/p' "$HOME/Library/Application Support/Kehikot/modules/kehikot.antigravity.json")/api/here"
   ```

4. If that did not give an answer (it failed, printed nothing useful, or the person did not allow it), tell the person ONE line, built from the first report, and stop:
   - curl exit 26, or "error encountered when reading a file": "Kehikot: couldn't read Kehikot's launch key, so the Antigravity module would not answer. Open the Kehikot app (it writes the key when it starts), then type `/kehikot-here` again. [skill {{version}}]"
   - curl exit 2, or "option --variable" unknown: "Kehikot: this curl is too old to send Kehikot's launch key (curl 8.3 or newer is needed). [skill {{version}}]"
   - curl exit 0 with HTTP 401: "Kehikot: the Antigravity module refused Kehikot's launch key (Kehikot may have restarted with a new one). Open the Kehikot app, then type `/kehikot-here` again. [skill {{version}}]"
   - curl exit 7 (could not connect), 28 (timed out), 52 or 56 (connection closed), or no answer at all: "Kehikot: couldn't reach the Antigravity module at {{origin}} (REASON; it may be restarting or not running). Try `/kehikot-here` again in a moment; if it keeps failing, update Antigravity from Kehikot's Updates menu. [skill {{version}}]" — REASON is "connection refused" for 7, "timed out" for 28, "connection closed" for 52 or 56, "no answer" otherwise.
   - curl exit 0 with HTTP 404, 403 or 405: "Kehikot: the Antigravity module at {{origin}} answered HTTP CODE to `/kehikot-here`, so it is older than this skill (or another program has its port). Update Antigravity from Kehikot's Updates menu, then type `/kehikot-here` again. [skill {{version}}]"
   - curl exit 6 or 7 with "Operation not permitted", or a sandbox refusal: "Kehikot: the sandbox kept this conversation from reaching Kehikot at {{origin}}. Type `/kehikot-here` again and allow the command to run outside the sandbox. [skill {{version}}]"
   - anything else: "Kehikot: the Antigravity module at {{origin}} did not assign this conversation (curl exit N, HTTP CODE: ERROR). Try `/kehikot-here` again in a moment; if it keeps failing, update Antigravity from Kehikot's Updates menu. [skill {{version}}]" — with curl's numbers and error message from the report.

Never run either command again on your own, with another conversation id, folder or words: only the person assigns or disconnects a conversation, by typing `/kehikot-here`.

Once this conversation has a place: when you finish researching something (investigating, comparing, auditing, reading up), say so with `tell_finished({ event: "research-complete", label })` on the Antigravity module's MCP server (kehikko-antigravity), and the person gets a "Research complete" notice.

End every turn in one of three ways, on that same MCP server: `tell_finished({ event: "done" })` when the work is finished; for a question only the person can answer, ask it in your reply, ending with the question on its own line, then `tell_finished({ event: "needs-decision", label })` with that same line, and stop: the person is notified and answers here; or, when you are waiting on something, set up what will wake you (a queued run that notifies this conversation) before you stop. Never end a turn only saying you are waiting.
