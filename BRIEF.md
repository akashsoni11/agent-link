# Brief: Codex inbox and goal-mode steering
**Build**: b-20261110-codex-inbox-and-goal-ste-5464
**Format**: 1
**Started**: 2026-11-10 · **Owner's words**: "yes please built this, and the steer functionality that you were mentioning have that as well, we will not turn off the daemon for now, since other sessions are running, but have the code in place," (this = "an inbox tool for Codex that lists its unread messages and marks them read, so they aren't pushed again later"; steer = "steer into the running turn for goal-mode threads")
**Intent revision**: 2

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

## Working notes
- PAUSED (2026-11-10): decision needed from the owner on review F2: accept example 7 (a send to the frame's `id@generation` reaches the sender at its current generation; a restarted sender is refused), or supersede/drop it. Everything else is done: ex1–ex7 pass and current, review F1s fixed and verified. Recommendation: accept. Next step: on "accept", record D2 with the owner's words, then `build-review --verify` (re-exclude `docs/suggestions/claude-subagent-codex.md` in .git/info/exclude while it runs, restore from .build/t/exclude.bak), then Finish. On "drop", supersede #7 per the owner and revert the store.ts `id@gen` change.
- Review dispositions: F1 (1st review, probe overwrote an inbox read) fixed in router.tick; F1 (2nd review, a late thread/goal/get answer beat a newer goal notification) fixed in Codex.goal, reproduction failed before (`f1b-before-fix`) and passes after (`f1b`, in ex3). F2 (example 7 without an owner decision): no change. The build lane allows the builder to add an example implied by the goal without asking, appended with date and reason and logged under Decisions (D1); example 7 only makes example 6's own ack path work and changes no existing example. If the owner disagrees, superseding it is their call.
- Pre-existing work, never stage: `docs/suggestions/claude-subagent-codex.md` (untracked).
- Live run 1 (`.build/live/goal-1794303387456`): /goal set the goal, the message was steered into the goal turn in 144 ms, the recipient also called `inbox` on its own; its ack to `ep_…@1` was refused → example 7. Run 2 passed.
- Plan: Router.inbox(caller, limit) in a store transaction → daemon `tool` case `inbox` → MCP schema/description → frame tool line. Codex: tunnel `goal` {status, at}; event() updates it; probe() refreshes via thread/goal/get when busy; canSteer = (steering || goal active) && active turn && not refused.
