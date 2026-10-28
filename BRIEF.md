# Brief: Delivery to long-running Codex workers
**Started**: 2026-10-28 · **Owner's words**: "Fix agent-link delivery to long-running Codex workers (from the 2026-10-28 memac delivery report): (1) queued messages to a joined-but-busy target must not expire after 10 minutes — keep waiting while the target session is still joined and mid-turn; (2) add opt-in delivery into a running Codex turn (turn/steer) so a busy worker receives messages without waiting for its turn to end. Owner said: \"yes please fix these ASAP\"."

## Goal
A message for a Codex worker that sits in one long turn (e.g. a 30-minute cargo loop) is not lost:
it waits as long as the worker stays joined and busy, and is delivered when the turn ends. With
`"codex": { "steer": true }` in `<state>/config.json`, it is instead delivered into the running turn
with Codex's `turn/steer`, so the worker sees it at its next step.

## Success examples
<!-- append-only: never edit or delete an example's text. Add new ones at the end with "(added <date>: why)".
     Superseding needs the owner's decision: append "(superseded by #N, <date>: <owner's reason>)" to the
     old one and add #N with "(replaces #M, <date>)". -->
1. Given a queued notification and a queued request to a joined Codex endpoint whose activity is busy, when their 10-minute deadline passes, then both stay queued (no "expired before delivery" notice); when the endpoint goes idle they are delivered, and the request is open with a fresh deadline so the receiver's explicit reply closes it. A message whose target is joined but not busy (idle or unknown) still expires, and one whose target left still fails. Check: `node --test --test-name-pattern='busy wait' test/router.test.mjs`.
2. Given the real proxy, a joined thread mid-turn (turn/started seen) and steering enabled, when a message is queued, then the proxy sends `turn/steer` with exactly `threadId`, `expectedTurnId` (the active turn) and `input`, no `turn/start`, the message is delivered with that turn id, and neither the steered request nor the turn it joined auto-forwards a final answer. With steering off (the default), the same busy thread gets no `turn/steer` and the message stays queued. Check: `node --test --test-name-pattern='steer' test/codex-proxy.test.mjs`.
3. Given steering enabled and a turn that refuses `turn/steer` (native error, e.g. a review turn), when a message is queued, then it is not lost or marked failed: it is steered at most once in that turn and delivered with `turn/start` once the thread is idle. Check: `node --test --test-name-pattern='steer' test/codex-proxy.test.mjs`.
4. Given a daemon started with `<state>/config.json` `{"codex": {"steer": true}}` and a busy attached thread, when a peer sends a message, then the daemon delivers it with `turn/steer`; a daemon started without `steer` keeps it queued. Check: `node --test test/daemon-steer.test.mjs`.
5. Given the real installed Codex, a visible TUI joined through an isolated proxy with steering on and busy in a long shell command, when another joined Codex TUI sends it a tagged notification, then it is delivered while the recipient is still mid-turn and the recipient acts on the tag before that same turn ends. Check: `node scripts/live-steer.mjs`.
6. Given the change, when the full suite runs, then everything passes, and the watcher's comparison still accepts the current admitted Codex versions with `TurnSteerResponse` now relied upon. Check: `npm test` and `node scripts/compare-codex.mjs 0.164.0 0.165.0`.

## Constraints
- Do not restart the owner's launchd daemon or touch live TUIs attached to it (the memac workers are mid-task). The fix reaches them on the owner's next daemon restart; the finish gives the command.
- Steering is off by default and opted into by the owner per daemon; the sender cannot request it (design-overview "no sender-requested steering").
- Never change a session's permissions; `turn/steer` carries only `threadId`, `expectedTurnId`, `input`.
- Checks use isolated state under `.build/`; the live check may write Codex session rollouts under `~/.codex/sessions/`.

## Exclusions
- The intermittent "Failed to send" / socket timeouts on the Claude → stub leg (separate cause: daemon responsiveness under load ~70; not in the owner's two fixes).
- Grok steering; per-session (rather than per-daemon) steering opt-in.
- Resending the memac session's already-expired messages.

## Open assumptions
- "Busy" means the endpoint's recorded activity is `busy` (from Codex `turn/started`/`thread/status/changed` events and the delivery probe). Activity `unknown` keeps today's 10-minute expiry, so a target that stops reporting does not hold messages forever.
- A busy-held message's deadline moves forward 10 minutes at a time while the target stays busy; there is no overall cap (the owner can drop it with `resolve … drop`).
- Steering needs the active turn id, learned from `turn/started` or our own `turn/start`. A TUI that attached mid-turn (e.g. after a daemon restart) is steerable from its next turn; until then messages wait (fix 1).
- A steered message is "delivered" when Codex accepts the steer; the model sees it at its next step, which may be after a long-running tool call ends.

## Working notes
- Router: `expire()` extends the deadline of a queued message whose target is joined at the message's generation and busy. On delivery, an open request gets `expires_at = now + ttl`. `store.patch` gains `expires_at`.
- Adapter gains optional `canSteer(e)` / `steer(e, m, text)`; router uses them only when the probe says busy and `canSteer` is true; otherwise unchanged.
- Codex: `steer` flag (from `config.codex.steer`); tunnel tracks `active` turn from events; `steer()` sends `turn/steer`, marks the owned turn unclean, remembers a refused turn so it is not retried until the next turn.

## Finish
**Outcome**: ready with limitations
**Run**: `npm run build && launchctl kickstart -k gui/$(id -u)/local.agent-link.daemon` (busy-wait fix only); for steering too, first add `"steer": true` inside the `"codex"` block of `~/.local/state/agent-link/config.json` (create the file as `{"codex": {"steer": true}}` if absent). The restart disconnects attached TUIs once; it is not run for you because the memac workers are mid-task.

### Examples
| # | Example (short) | Result | Evidence |
|---|---|---|---|
| 1 | Busy joined target keeps queued messages past the deadline; request gets a fresh answer deadline; idle/unknown/left targets still expire | pass | `ex1` (fails on old code: `ex1-before-fix`) |
| 2 | Opt-in `turn/steer` through the real proxy with only threadId/expectedTurnId/input; no auto-answer from the steered turn; off by default | pass | `ex2` |
| 3 | A refused steer is tried once per turn, the message waits and is delivered by `turn/start` when idle | pass | `ex3` |
| 4 | Daemon `config.json` `codex.steer` turns steering on; without it a busy thread is not steered | pass | `ex4` |
| 5 | Real Codex 0.164.0 TUI mid-turn (`sleep 20` running) receives a peer notification by steer and acks it in the same turn | pass | `ex5` (one run failed because the pane started Codex 0.159.2, correctly refused; re-run passed) |
| 6 | Full suite; comparison accepts 0.162.1/0.164.0 → 0.165.0 with `TurnSteerResponse` relied upon | pass | `ex6` (40/40), `ex6-compare` |

### Checks
| Check | Result | Exit | Last run (UTC) | Secs | Runs | Candidate | Command |
|---|---|---|---|---|---|---|---|
| build | pass | 0 | 2026-10-28T06:28:11Z | 2 | 4 | current | `npm run build` |
| ex1 | pass | 0 | 2026-10-28T06:28:15Z | 1 | 6 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=busy\ wait test/router.test.mjs` |
| ex1-before-fix | FAIL | 1 | 2026-10-28T06:16:25Z | 1 | 1 | STALE 7b1f52ce7e2d | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=busy\ wait test/router.test.mjs` |
| ex2 | pass | 0 | 2026-10-28T06:28:16Z | 0 | 6 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=steer test/codex-proxy.test.mjs` |
| ex3 | pass | 0 | 2026-10-28T06:28:17Z | 1 | 5 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=steer test/codex-proxy.test.mjs` |
| proxy-all | pass | 0 | 2026-10-28T06:17:14Z | 6 | 1 | STALE 0dd257a5ecf5 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test test/codex-proxy.test.mjs test/router.test.mjs test/daemon-queue.test.mjs` |
| ex4 | pass | 0 | 2026-10-28T06:28:17Z | 2 | 4 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test test/daemon-steer.test.mjs` |
| ex6-compare | pass | 0 | 2026-10-28T06:28:33Z | 2 | 3 | current | `bash -c node\ scripts/compare-codex.mjs\ 0.164.0\ 0.165.0\ \&\&\ node\ scripts/compare-codex.mjs\ 0.162.1\ 0.165.0` |
| ex5 | pass | 0 | 2026-10-28T06:30:53Z | 19 | 4 | current | `node scripts/live-steer.mjs` |
| typecheck | pass | 0 | 2026-10-28T06:28:12Z | 2 | 4 | current | `npx tsc --noEmit -p .` |
| ex6 | pass | 0 | 2026-10-28T06:28:19Z | 13 | 4 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t npm test` |
| review-fixes-before | FAIL | 1 | 2026-10-28T06:24:22Z | 1 | 1 | STALE ceff32fb375e | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=steer\\|busy\ wait test/codex-proxy.test.mjs test/router.test.mjs` |
| refused-steer-before | FAIL | 1 | 2026-10-28T06:28:07Z | 1 | 1 | STALE 91c72558f244 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=steer test/codex-proxy.test.mjs` |

Source: .build/checks.log since d598bfc — 13 check name(s) ran, 0 listed but not run, 4 stale. Current candidate: b5c3214609ab.

The `*-before*` FAIL rows are deliberate reproductions on the pre-fix source (they must fail). Four ex runs at 06:24:41Z exited 127 from a shell-quoting mistake in my command, not the tests; they were re-run.

### Example changes since the brief
none

### Limitations
- **Unresolved review finding** (`src/codex.ts:241`): a `turn/start` reply that arrives after a newer turn's `turn/started` event overwrites the active turn id with the older one, so the next steer targets a finished turn. Codex refuses it and the message waits for idle (delivered then, never lost), so the effect is a missed steer, not a lost message. Likely fix: keep the event-learned id (`t.active ??= owned.turn`). Not applied: the lane allows one repair round after verification.
- A TUI attached mid-turn (including every TUI after the daemon restart) is steerable from its next turn; until then messages wait for idle (fix 1 covers them).
- A steered message is "delivered" when Codex accepts the steer; the model sees it at its next step, after any running tool call returns (in the live run, while `sleep 20` was still going).
- Busy-held messages have no overall cap; a target that stays `busy` forever holds them until the owner drops them (`node dist/cli.js resolve <id> drop`).
- Not addressed (excluded): the intermittent "Failed to send" on the Claude → stub socket under load ~70; a failed send can still have been stored, so check `trace` before resending.
- During the review, `docs/suggestions/claude-subagent-codex.md` (yours, untracked) was hidden via `.git/info/exclude`; the entry is removed at finish.

### Review
- `Review: BLOCK — 2 blocking finding(s) (codex, base d598bfc; .build/review.md)`: in-flight request deadline; steer acknowledged after the joined turn completed. Fixed in 184e311.
- `Review verify: BLOCK — 1 unresolved (0 not fixed, 1 new from the fixes; codex, fixes 3ceff56..184e311)`: a refused steer suppressed the clean auto-answer. Fixed in 2e23cc4 (auto-answer waits for an in-flight steer; only an accepted steer marks the turn unclean).
- `Review verify: BLOCK — 1 unresolved (0 not fixed, 1 new from the fixes; codex, fixes 3ceff56..2e23cc4)`: delayed `turn/start` reply overwrites a newer active turn. Left under Limitations.
