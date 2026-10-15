# Findings: Grok live membership, delivery and approvals (2026-10-15)

How the Grok adapter (`src/grok.ts`) tells a live, visible Grok session from a saved one, and how it
delivers and correlates turns. Run with the owner's live-validation approval: paid turns only in
test-owned Grok TUIs (visible Superset panes) on test-owned leader sockets, no persistent user-setting
changes. Grok CLI 1.0.52 (`0920c8169e27`), model `grok-4.6`, macOS.

**Answer: Grok liveness can be established from native state, and fails closed.** A session joins
only when all of these hold:

1. exactly one entry for the session, and exactly one for its TUI pid, in `~/.grok/active_sessions.json`;
2. that pid is running a `grok` command whose start time matches the entry's `pid_start` (µs);
3. `lsof` shows that TUI connected to the configured leader socket, whose leader (pid from
   `<socket>.lock`) is listening on that exact path;
4. the leader's roster (`_x.ai/sessions/list`) lists the session as `resident: true`;
5. the conversation already has a turn (the `session/load` replay or a live `turn_completed`).

The binding is `<leader socket>|tui:<pid>:<pid_start>`; the leader pid is checked but not bound.

Checks (in the lane's `.build/checks.log`):

| Check | What it shows |
|---|---|
| `grok-live` `node scripts/grok-live.mjs spikes/evidence/2026-10-15-grok-live.json` | live: real TUIs, real adapter/Router/Store (exit 0) |
| `grok-test` `node --test test/grok.test.mjs` | protocol fixture in the real process topology; membership and delivery guards |
| `lane-build`, `lane-test` | `tsc` and the lane's whole `npm test` |

The fixture tests reproduce Grok's messages as captured live; they are not evidence of live behaviour
on their own. A mutation pass (breaking each guard in `dist/grok.js` in turn: tab ambiguity, leader
linkage, pid start, home view, consent, interjection, binding revalidation, stop reason) made the
tests fail every time.

## Native facts observed

### What is not liveness

- `session/list` is saved history (confirmed again: dozens of saved sessions, no live marker).
- Roster `resident: true` is not liveness either. After a TUI was closed, its session stayed
  resident (`activity: idle`) because agent-link's own client had loaded it. Only the registry entry
  with a matching live process proves a window.
- The registry lists every **open** session of a TUI. After `/new`, the same TUI pid had two
  entries (old and new); the old conversation stays open in the background and nothing native says
  which is on screen. The adapter treats a pid with more than one open session as ambiguous: none of
  its sessions is a recipient. A closed TUI's entries disappeared immediately.

### Leader linkage

- A `grok --leader --leader-socket S` TUI started a leader child (`grok agent leader
  --no-exit-on-disconnect --relay-on-demand …`, no socket in its argv) that listens on `S` and
  writes its pid to `S` minus `.sock` plus `.lock`. A second `--leader` TUI on the same socket
  connected to that leader.
- `lsof -U -F pdn`: each leader-side accepted socket is reported with the bound path; the TUI's
  socket is reported as `->0x<address of the leader's socket>`. That pairing is the linkage check.
- The lock pid changed once during exploration (64749, a TUI child, to 48539, parent pid 1).
  Not investigated; consistent with the 2026-10-13 note that a `--leader` TUI can take over the
  leader. In the live check the leader did not change when the second TUI started. Hence the leader
  pid is not part of the binding.
- The Superset `grok` wrapper passes arguments through unchanged (`exec "$REAL_BIN" "$@"`).

### Visibility

- A TUI started without a prompt shows its home view. A turn submitted to that fresh session over
  ACP ran but did **not** appear in the window (checked twice). With a conversation on screen
  (a TUI started with a prompt), injected turns appeared in the window with their answers.
  So a session with no turn yet does not join; the user's first prompt in a window makes it a
  recipient.

### Delivery and correlation

| Event (leader → every client) | Use |
|---|---|
| `_x.ai/queue/changed` `entries[{id, text}]`, then `runningPromptId` | native acknowledgement, within ~2 ms of `session/prompt`; `id` is the prompt id (the turn id). Matched by exact text, which carries the unique message id |
| `session/update` `agent_message_chunk` / `tool_call` with `params._meta.promptId` | answer text attributed to that prompt; the answer is the text after the last tool call |
| `turn_completed {prompt_id, stop_reason}`, `_x.ai/session/prompt_complete`, the `session/prompt` result `_meta.promptId` | completion of exactly that prompt |
| `_x.ai/sessions/changed` / roster `activity` (`idle`, `working`, `dormant`, …) | busy check before submitting |
| `_x.ai/session/update` during `session/load` | history replay; ignored for correlation, counted for "has a turn" |

- The leader **queues** a prompt submitted while a turn runs; it does not return busy. The adapter
  therefore submits only when the roster says `idle`; if a human prompt wins the race, the peer
  prompt runs after it and is still attributed exactly by its prompt id.
- Typing into the TUI during a peer turn created a separate queued prompt (own prompt id) that ran
  afterwards; it did not mix into the peer turn's output. Any other `user_message_chunk` inside a
  running peer turn marks it unclean (no automatic answer).
- `session/load` with `mcpServers` started the per-session MCP server as a child of the leader
  (as in spike 4). Live: the model's tool call reached agent-link's tool socket carrying the
  `AGENT_LINK_GROK_TOKEN` from that MCP process's environment; `authenticate(token)` returned the
  exact endpoint and generation; the model's arguments (`{note}`) carried no identity. The live
  check used a Grok-lane fixture MCP server (`test/fixtures/grok/mcp-probe.mjs`), not the production
  `agent-link` MCP server; the parent wires and live-checks the production one.
- `session/load` runs the session's `session_start` hooks again (the user's global `cmux-session`
  hook failed harmlessly, as before).

### Approvals

- The user's Grok config is `permission_mode = "always-approve"` (R-1). A tool call showed
  `pending_interaction {kind: "permission"}` then `interaction_resolved` 3 ms later.
- A TUI started with `--permission-mode default` (session flag; `~/.grok/config.toml` hash
  unchanged) still reported `yolo: true` in the leader roster and its `echo` command was approved
  the same way. So in leader mode the TUI flag did not make Grok ask; an ask-first test still needs a
  config change (owner decision; design follow-up).
- No agent-to-client request reached agent-link's client in any test. Policy implemented: any such
  request gets a JSON-RPC error (never an approval), a notice, and the turn is not auto-forwarded;
  a `pending_interaction` unresolved after 10 s records "waiting on human/native request".

### Folder trust

- Starting Grok in `.build/live-grok` (inside this repo) showed "Do you trust the contents of this
  directory? /Users/tanujsharma/Projects/agent-link"; answering would write `~/.grok/trusted_folders.toml`.
  It was left unanswered. Live runs use `~/Projects`, which is trusted by an exact entry and not a git
  repository.

## Live check result (`spikes/evidence/2026-10-15-grok-live.json`)

| Step | Result |
|---|---|
| TUI with a turn | joined; binding `<run>/l.sock\|tui:48795:1792063619447711` |
| second TUI, no turn (home view) | not joined; first endpoint's generation unchanged; leader pid unchanged |
| request to the joined session | delivered in 289 ms, turn = native prompt id; model called the MCP tool; identity from token; answer `LIVE-ANSWER-1` forwarded as the exact reply; visible in the pane |
| human turn running (`sleep 20`) | peer notification stayed queued (`native busy; waiting for idle`), delivered after idle; no automatic answer for a notification |
| `/new` in the window | endpoint left; a message queued for it failed (`endpoint gone or generation changed`) |
| panes closed | registry entries gone; nothing joined |

The live check ran before two later changes to `src/grok.ts`: the read-only `probe()` method
(added for the router) and the 5 s roster timeout below. Both are covered by the fixture tests
only. One diagnostic was recorded: after the panes closed, a roster call timed out (then 30 s), so that
refresh joined nothing. The roster timeout is now 5 s. Cause not investigated.

## Not established

- Ask-first Grok approvals (needs a Grok config change).
- The production `agent-link` MCP server under Grok (parent integration).
- Behaviour when the leader process is replaced while a peer turn runs (handled conservatively:
  `x.ai/leader_reconnected` or a lost connection abandons the turn without an automatic answer).
- Which open tab is on screen when a TUI holds several sessions (treated as ambiguous).
- Grok versions other than 1.0.52 (joining refused with a diagnostic).

## Cleanup

All test panes closed; the test leaders started for these runs were stopped by the pid in their own
lock files; the runtime directory `.build/live-grok` was removed. The 9 registry entries belonging to
other Grok sessions were only read. `~/.grok/config.toml` and the trust list were not changed. Grok
wrote its normal session files for the test sessions under `~/.grok/sessions`.
