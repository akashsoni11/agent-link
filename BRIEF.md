# Brief: Spawned-worker robustness from the 3-worker field test
**Started**: 2026-10-28 · **Owner's words**: (via `exploration-related-14`, on Tanuj's behalf) "Spawn test results: 3 Codex workers ran a real task end to end. There are 18 review findings for you to triage. They're unverified static reviews … please verify each before fixing." Reports: `/Users/tanujsharma/Projects/exploration-related/explore/014-tui-subagent-spawning/spawn-test/review-rv{1,2,3}.md`.

## Goal
Spawned Codex workers never get stuck half-started or half-killed. A spawn whose CLI dies is cleaned up by the daemon. Kill runs to completion in the daemon and fences delivery while it does. A kill that can't confirm the worker stopped exits non-zero and says why. The worker status and events reflect pane loss, approval waits during kickoff, and the turn they actually belong to.

## Success examples
<!-- append-only: never edit or delete an example's text. Add new ones at the end with "(added <date>: why)".
     Superseding needs the owner's decision: append "(superseded by #N, <date>: <owner's reason>)" to the
     old one and add #N with "(replaces #M, <date>)". -->
1. Given a spawn CLI SIGKILLed after its tmux session exists, both before the TUI joins and after it joins but before READY, when the daemon notices that the spawning process is gone, then within 10 s the TUI and tmux session are gone, the worker is `failed` with reason `spawn_abandoned…`, its name and slot are free (a new spawn with that name succeeds), and re-running the first `--request-id` returns that failed state without launching. Check: `node --test --test-name-pattern='abandon' test/spawn.test.mjs`.
2. Given early or degraded spawn failures, then nothing is left running or reserved:
   - tmux missing → `launch_failed` JSON before anything is reserved;
   - the daemon becomes unreachable after the TUI joins → the CLI still stops the pane and TUI it started, and exits `ready_timeout`;
   - two concurrent spawns with the same `--request-id` → one worker, and both print its state;
   - two concurrent spawns with the same name → one `ready`, one `name_taken`;
   - a first completed kickoff turn whose answer is not exactly `READY <name>` → `kickoff_not_acknowledged`, even if a later turn says `READY <name>`.

   Check: `node --test --test-name-pattern='spawn robust' test/spawn.test.mjs`.
3. Given `kill w1`:
   - when a queued message's delivery probe is in flight as kill starts, then that message is never submitted (no `turn/start` for it);
   - when the native interrupt takes 7 s, then kill still completes every step and exits 0;
   - when the TUI is gone and the app-server can't be reached, or a pane process survives SIGKILL, then kill exits 1 and its JSON names the unconfirmed step.

   Check: `node --test --test-name-pattern='kill' test/spawn.test.mjs`.
4. Given a ready worker:
   - when its tmux pane is killed while the TUI process survives, then within 10 s it becomes `exited` and the spawner gets one `worker_exited`;
   - when the session survives but the worker's pane is gone, then `workers --json` shows `pane_alive: false`;
   - when a starting worker's kickoff turn waits on an approval, then `worker_waiting_on_human` is pushed;
   - when turn A ends silently and turn B messages the orchestrator within A's grace period, then A still gets its `worker_turn_completed_without_answer`.

   Check: `node --test --test-name-pattern='worker events' test/spawn.test.mjs`.
5. Given the owner's existing mailbox (created by the previous release, with its `workers` table), when the new daemon opens it, then the new worker columns are added and the old rows still read. Given everything else, the full suite passes, and the live real-Codex check passes again with kill now done by the daemon. Check: `node --test --test-name-pattern='workers migration' test/queue.test.mjs` and `npm test` and `node scripts/live-spawn.mjs`.

## Constraints
- Don't restart the owner's launchd daemon or touch its live workers or TUIs. Checks use isolated state, tmux sockets and app-servers.
- Additive migration only: the owner's live `mail.sqlite` already has the previous `workers` table.
- Same keep-as-is rules as before: no keystroke injection, no answering trust or approval prompts, version gate kept, no Codex config edits.

## Exclusions
- rv3-6 (`worker_ready` push): kept as the documented deviation, because spawn returns ready synchronously.
- The slot pool, receipts and `respawn`, as before.

## Open assumptions
- The spawning CLI's lease is its pid plus process start time, recorded at reserve. A dead or reused pid means the spawn is abandoned. There is no wall-clock cap: the CLI's own `--timeout` bounds a live spawn.
- The daemon runs tmux by the absolute binary path and socket path recorded at spawn, and runs `ps` from `/bin`. This works under launchd's PATH.
- `READY <name>` must be the whole trimmed answer of the first completed turn on the thread (a trailing `.` is allowed).
- Scope files are read through one `O_NOFOLLOW` descriptor that is checked with `fstat`, with the byte limit applied to what is actually read. There's no race test for this; it's a code-level fix.
- A silent turn counts as answered only by a message created between its start (or the previous turn's end) and the next turn's start.

## Working notes
- `src/procs.ts`: shared process helpers (table, descendants, stop trees, thread env scan) for the CLI and the daemon.
- The daemon's `worker.kill` does the whole kill: fence the endpoint in the router and wait for in-flight delivery, drop queued messages, native stop (falling back to the backend if the tunnel drops), command, TUI and pane trees, `tmux kill-session`, endpoint left. The CLI calls it with a long IPC timeout. On spawn failure, the CLI also stops its locally known pane, TUI and session if the daemon can't be reached.
- New worker columns: `tmux_bin`, `spawner_pid`, `spawner_start`.
- Router: re-read the message before `beginAttempt`; `fence(endpoint)` / `drain(endpoint)`.
