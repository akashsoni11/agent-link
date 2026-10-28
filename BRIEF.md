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
