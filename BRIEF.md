# Brief: Codex inbox and goal-mode steering
**Build**: b-20261110-codex-inbox-and-goal-ste-5464
**Format**: 1
**Started**: 2026-11-10 · **Owner's words**: "yes please built this, and the steer functionality that you were mentioning have that as well, we will not turn off the daemon for now, since other sessions are running, but have the code in place," (this = "an inbox tool for Codex that lists its unread messages and marks them read, so they aren't pushed again later"; steer = "steer into the running turn for goal-mode threads")
**Intent revision**: 3

## Goal
A Codex (or Grok) session can call an agent-link `inbox` tool at any time, even mid-turn, to read the
peer messages still waiting for it; what it reads counts as delivered and is never pushed into its
conversation again. A Codex thread that is running a goal (Codex starts each next turn itself, so the
thread is never idle) gets peer messages delivered into its running turn with `turn/steer`, without
the owner turning on `codex.steer`.

## Success examples
<!-- append-only: never edit or delete an example's text. Add new ones at the end with "(added <date>: why)".
     Superseding needs the owner's decision: append "(superseded by #N, <date>: <owner's reason>)" to the
     old one and add #N with "(replaces #M, <date>)". -->
1. Given a daemon with a joined Codex thread that is busy (steering off, no goal) and two queued messages to it (a notification and a request) plus one queued message to another endpoint, when the Codex thread calls the `inbox` tool through the daemon's tool socket, then it gets exactly its two messages with id, kind, sender name and id, body, and for the request how to answer it with `reply`; both are now `delivered` with reason `read via inbox` and one attempt with outcome `inbox` in `trace`; a second `inbox` call returns none; when the thread then goes idle, neither is pushed (no `turn/start` for them); the request is `open` with an answer deadline about 10 minutes from the read, and the thread's `reply` to it is accepted and closes it. Check: `node --test test/daemon-inbox.test.mjs`.
2. Given queued messages to a caller, when it calls `inbox`, then it does not get: a message whose native submission is in flight (pending attempt), a message already expired, a message addressed to an earlier generation of the caller, or another endpoint's message; `limit` bounds a batch (oldest first) and the result says how many remain; a caller that is not joined is refused. Check: `node --test --test-name-pattern='inbox' test/router.test.mjs`.
3. Given the real proxy, a joined thread busy in a turn whose goal is `active` (learned from a `thread/goal/updated` notification, or from `thread/goal/get` when no notification was seen), and steering off, when a message is queued, then it is delivered with `turn/steer` carrying only `threadId`, `expectedTurnId` (the running turn) and `input`, with no `turn/start`, framed as delivered into the running turn. When the goal is `paused`/`complete` or cleared (`thread/goal/cleared`), the same busy thread is not steered and the message stays queued. Check: `node --test --test-name-pattern='goal' test/codex-proxy.test.mjs`.
4. Given a daemon started without `codex.steer`, when a peer sends to a busy Codex thread with an active goal, then the daemon delivers it with `turn/steer`; a busy thread with no goal is still not steered (the existing test). Check: `node --test test/daemon-steer.test.mjs`.
5. Given the change, when the full suite runs, then everything passes, the frame's tool list, the MCP descriptions, the README and `skills/agent-link/SKILL.md` name `inbox`, and the watcher's comparison still accepts the admitted Codex versions with the goal surface now relied upon. Check: `npm run build && npm test` and `node scripts/compare-codex.mjs 0.165.0 0.167.0`.
6. Given the real installed Codex 0.167 TUI joined through an isolated daemon with steering off, when its thread runs an active goal and a second real TUI sends it a tagged notification, then the message is delivered by `turn/steer` while the recipient is mid-turn and the recipient acks the tag. Check: `node scripts/live-goal-steer.mjs`.
7. Given a message frame that names its sender as `<id>@<generation>`, when the receiver sends to that exact token, then it reaches the sender while that generation is current, and a restarted sender (newer generation) is refused with a reason saying it restarted. Check: `node --test --test-name-pattern='identity' test/router.test.mjs`. (added 2026-11-10: the first ex6 live run showed a real Codex copying `ep_…@1` from the frame as `to`, so its ack was refused as "no joined target"; acking a steered message is part of example 6)

## Constraints
- Do not stop, restart or reconfigure the owner's running agent-link daemon (`pid 1457`), its state under `~/.local/state/agent-link`, or any live TUI attached to it: other sessions depend on it. The code takes effect on the owner's next restart; the Finish gives the command.
- Checks use isolated state under `.build/`; the live check may write Codex session rollouts under `~/.codex/sessions/` and uses Superset terminals, as the earlier live checks did.
- `turn/steer` carries only `threadId`, `expectedTurnId`, `input`; never change a session's permissions or settings, and never set, pause or clear a goal on the owner's threads.
- Senders still cannot request steering; goal steering is decided from the receiver's own goal state.

## Exclusions
- Marking messages read for Claude or Pi endpoints (they get native push delivery, not MCP tools).
- Draining or dropping the 24 messages already queued for `codex-27822533` on the live daemon.
- An owner `drop` for queued messages, and the daemon's high CPU use.
- Grok goal steering (Grok has no goal surface here).

## Open assumptions
- Codex's wire protocol has no per-turn "trigger" field (`Turn` in 0.167 has none), so "a goal turn" is detected as: the thread is busy and its goal status is `active`. A human-started turn while a goal is active is therefore also steered; that is acceptable because the goal will start another turn right after it anyway.
- Goal state comes from `thread/goal/updated` / `thread/goal/cleared` on the TUI's connection, plus a `thread/goal/get` from the delivery probe when the thread is busy and the goal state is unknown or older than 30 s. A Codex version without the goal methods answers with an error, read as "no goal".
- A message read via `inbox` is `delivered` with `turn_id` null, so no turn's final answer is ever auto-forwarded as its answer; a request read this way must be answered with `reply`.
- `inbox` returns at most 20 messages by default (cap 50), oldest first, to bound tool output (16 KiB each).

## Decisions
- D1 (2026-11-10, rev 2): builder — added example 7 (the frame's `id@generation` is accepted as a send target) as implied by example 6, whose recipient must ack the steered message: the first live run's ack was refused because Codex addressed the sender by the frame's `ep_…@1` token. No existing example changed.
- D2 (2026-11-10, rev 3): owner — accepted example 7: "ok add this , I accept it" (after the explanation of the `id@generation` send target and its test).

## Working notes
- Review dispositions: F1 (1st review, probe overwrote an inbox read) fixed in router.tick; F1 (2nd review, a late thread/goal/get answer beat a newer goal notification) fixed in Codex.goal, reproduction failed before (`f1b-before-fix`) and passes after (`f1b`, in ex3). F2 (example 7 without an owner decision): resolved by the owner's acceptance (D2); earlier note kept for history: The build lane allows the builder to add an example implied by the goal without asking, appended with date and reason and logged under Decisions (D1); example 7 only makes example 6's own ack path work and changes no existing example. If the owner disagrees, superseding it is their call.
- Pre-existing work, never stage: `docs/suggestions/claude-subagent-codex.md` (untracked).
- Live run 1 (`.build/live/goal-1794303387456`): /goal set the goal, the message was steered into the goal turn in 144 ms, the recipient also called `inbox` on its own; its ack to `ep_…@1` was refused → example 7. Run 2 passed.
- Plan: Router.inbox(caller, limit) in a store transaction → daemon `tool` case `inbox` → MCP schema/description → frame tool line. Codex: tunnel `goal` {status, at}; event() updates it; probe() refreshes via thread/goal/get when busy; canSteer = (steering || goal active) && active turn && not refused.

## Finish
**Outcome**: ready with limitations
**Candidate**: 3b09b09c862a
**Intent**: 56a34e9389ec (revision 3)
**Run**: `launchctl kickstart -k gui/$(id -u)/local.agent-link.daemon` (the code is already built into `dist/`; the restart drops attached Codex windows' connection once, so it is the owner's to run when convenient)

### Examples
| # | Example (short) | Result | Evidence |
|---|---|---|---|
| 1 | Busy Codex thread reads its two waiting messages via `inbox` through the daemon; marked delivered (`read via inbox`, `inbox` attempt); never pushed when idle; read request stays open ~10 min and `reply` closes it | pass | `ex1` |
| 2 | `inbox` excludes in-flight, expired, earlier-generation and other endpoints' messages; `limit` batches with `remaining`; retries replay; unjoined caller refused; a read during a pending probe stands | pass | `ex2` (probe race: `f1-before-fix` failed, `f1` passed) |
| 3 | Real proxy: active goal (notification or `thread/goal/get`) is steered with only threadId/expectedTurnId/input and no opt-in; paused/complete/cleared/unknown wait; a late lookup never beats a newer notification | pass | `ex3` (late-lookup race: `f1b-before-fix` failed, then passed) |
| 4 | Daemon without `codex.steer`: active goal steered, paused goal and no goal not steered | pass | `ex4` |
| 5 | Full suite (85/85), comparison accepts 0.165.0→0.167.0 with the goal surface relied upon, docs/frame/MCP name `inbox` | pass | `ex5` |
| 6 | Real Codex 0.167 TUI with `/goal` active, no steer opt-in, receives a tagged peer notification mid-turn (229 ms) and acks it | pass | `ex6` (run 1 failed on the ack address → example 7; later runs passed) |
| 7 | Frame's `id@generation` accepted as a send target at the current generation; restarted target refused | pass | `ex7`; owner accepted (D2) |

### Checks
| Check | Result | Exit | Last run (UTC) | Secs | Runs | Candidate | Command |
|---|---|---|---|---|---|---|---|
| ex2 | pass | 0 | 2026-11-10T09:55:09Z | 1 | 6 | current | `node --test --test-name-pattern=inbox test/router.test.mjs` |
| ex1 | pass | 0 | 2026-11-10T09:55:07Z | 1 | 4 | current | `node --test test/daemon-inbox.test.mjs` |
| ex3 | pass | 0 | 2026-11-10T09:55:09Z | 1 | 4 | current | `node --test --test-name-pattern=goal test/codex-proxy.test.mjs` |
| ex4 | pass | 0 | 2026-11-10T09:55:10Z | 2 | 4 | current | `node --test test/daemon-steer.test.mjs` |
| ex5 | pass | 0 | 2026-11-10T09:55:13Z | 80 | 4 | current | `` bash -o pipefail -c npm\ run\ build\ \&\&\ npm\ test\ 2\>\&1\ \\|\ tail\ -12\ \&\&\ AGENT_LINK_SURFACES=\$HOME/.local/state/agent-link/codex-surface\ node\ scripts/compare-codex.mjs\ 0.165.0\ 0.167.0\ \&\&\ grep\ -q\ \"inbox\ \(read\ waiting\ messages\ now\"\ dist/router.js\ \&\&\ grep\ -q\ \"inbox:\"\ dist/mcp.js\ \&\&\ grep\ -q\ \"\\|\ \\\`inbox\\\`\"\ README.md\ \&\&\ grep\ -q\ \"MCP\ \\\`inbox\\\`\"\ skills/agent-link/SKILL.md\ \&\&\ echo\ DOCS-OK `` |
| ex6 | pass | 0 | 2026-11-10T09:56:33Z | 83 | 4 | current | `node scripts/live-goal-steer.mjs` |
| ex7 | pass | 0 | 2026-11-10T09:55:13Z | 1 | 3 | current | `node --test --test-name-pattern=identity test/router.test.mjs` |
| f1-before-fix | FAIL | 1 | 2026-11-10T09:48:38Z | 0 | 1 | STALE e3a7f6706645 | `node --test --test-name-pattern=pending\ delivery\ probe test/router.test.mjs` |
| f1 | pass | 0 | 2026-11-10T09:48:45Z | 0 | 1 | STALE 645b4f221ba7 | `node --test --test-name-pattern=pending\ delivery\ probe test/router.test.mjs` |
| f1b-before-fix | FAIL | 1 | 2026-11-10T09:54:47Z | 1 | 1 | STALE 3a3dcc979e64 | `node --test --test-name-pattern=late\ thread/goal/get test/codex-proxy.test.mjs` |
| f1b | pass | 0 | 2026-11-10T09:54:56Z | 0 | 1 | current | `node --test --test-name-pattern=late\ thread/goal/get test/codex-proxy.test.mjs` |

Source: .build/builds/b-20261110-codex-inbox-and-goal-ste-5464/checks.log — 11 check name(s) ran, 0 listed but not run, 3 stale. Current candidate: 3b09b09c862a.
Latest output per check: .build/builds/b-20261110-codex-inbox-and-goal-ste-5464/output/<name>.log (not committed).

### Tests
- Added `test/daemon-inbox.test.mjs` (pull delivery end to end through the tool socket).
- Extended `test/router.test.mjs`: inbox filtering/batching/retry, inbox vs pending probe (review F1), `id@generation` addressing.
- Extended `test/codex-proxy.test.mjs`: goal steering states, and late `thread/goal/get` vs newer notification (review F1, 2nd review).
- Extended `test/daemon-steer.test.mjs` (goal active/paused without opt-in) and `test/compare-codex.test.mjs` (goal surface change fails comparison).
- Added `scripts/live-goal-steer.mjs` (real Codex, isolated daemon and app-server).

### Intent changes since the brief
- D1 (2026-11-10, rev 2): builder — added example 7 (the frame's `id@generation` is accepted as a send target), implied by example 6.
- D2 (2026-11-10, rev 3): owner — accepted example 7: "ok add this , I accept it".

### Limitations
- Nothing is live until the owner restarts the daemon (pid 1457, started 2026-11-03); the build did not touch it. New Codex sessions already get `dist/mcp.js` with `inbox`, which answers `unknown tool` from the old daemon until then; the symlinked skill says so.
- Whether a Codex 0.167 window reconnects by itself after a daemon restart is not verified (2026-10-16 notes say a 0.163 window did not; 2026-10-28 notes say they do). Worst case: relaunch with `codex resume <thread>`; the running goal turn lives in the app-server and is not interrupted.
- On restart, a reconnecting Codex window rejoins at a new generation, so messages still queued for its old generation (the 24 for codex-27822533) fail with "endpoint gone or generation changed" and their senders get notices.
- Goal steering also steers a human-started turn while a goal is active (no per-turn trigger exists on the wire); accepted in Open assumptions.

### Review
**Open blockers**: none
**Non-blocking limitations**: 1 — the reviewer judged the full suite and live run from recorded evidence rather than re-running them.
- Review 1: BLOCK — F1 (a pending probe overwrote an inbox read) fixed with a state re-check right after the probe; F2 (missing Decisions line) fixed by recording D1.
- Review 2 (required because recording D1 changed the intent): BLOCK — F1 (a late `thread/goal/get` answer beat a newer goal notification) fixed so a notification received during the lookup wins; F2 (example 7 lacked owner approval).
- `Review verify: BLOCK — 1 unresolved (F2)`; F2 needed the owner's word, given as D2.
- Review 3 (required because D2 changed the intent): `Review: PASS (codex, base a7636d2; .build/builds/b-20261110-codex-inbox-and-goal-ste-5464/review.md)`.
