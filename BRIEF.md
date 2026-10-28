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

## Finish
**Outcome**: ready with limitations
**Run**: `npm run build && launchctl kickstart -k gui/$(id -u)/local.agent-link.daemon` (loads the new `worker.kill` method and migrates the workers table; your Codex TUIs reconnect by themselves in about 2 s). Then try `node dist/cli.js spawn codex --name try1 --cwd "$PWD" --json` and `node dist/cli.js kill try1 --json`. Not run for you because it restarts your live daemon.

### Triage of the 16 field-test findings
| Finding | Verdict | Fix |
|---|---|---|
| rv1-1 CLI death leaves a half-spawn | real | spawner lease (pid + start time); the daemon reaps it as `spawn_abandoned` (ex1) |
| rv1-2 pane cleanup needs stored metadata | real | session recorded and tagged before creation; the CLI sends local pane info on failure (ex1, review fix) |
| rv1-3 daemon outage stops local cleanup | real | the CLI stops its own pane and session when the daemon can't (ex2) |
| rv1-4 missing tmux leaks a reservation | real | tmux resolved before reserving (ex2) |
| rv1-5 concurrent request-id / name race | real | every check reruns after the scope read, synchronously up to the insert; a duplicate request waits for the original (ex2) |
| rv1-6 READY not tied to the kickoff | real | the thread's first completed turn must answer exactly `READY <name>`, else `kickoff_not_acknowledged` (ex2) |
| rv2-1 dropped mail can still start a turn | real | router fence + drain; the message is re-read after the probe (ex3) |
| rv2-2 5 s IPC deadline aborts kill | real | the whole kill runs in the daemon; the CLI waits up to 180 s; the socket idle timeout ends once a request has arrived (ex3) |
| rv2-3 native errors give exit 0 | real | `unconfirmed[]` names each step; `kill_unconfirmed` exits 1; a dropped tunnel falls back to the backend (ex3) |
| rv2-4 surviving pane processes ignored | real | reported and counted in the exit decision (ex3) |
| rv3-1 a later turn's message excuses a silent turn | real | the message must fall within that turn's own window (ex4) |
| rv3-2 pane loss → no `worker_exited` | real | the daemon checks the pane about every 2 s (ex4) |
| rv3-3 `pane_alive` = session exists | real | checks the worker's own pane (ex4) |
| rv3-4 no human-wait events while starting | real | emitted for starting workers too (ex4) |
| rv3-5 scope check/read TOCTOU | real | one `O_NOFOLLOW` descriptor, `fstat`, bounded read (code-level; no race test) |
| rv3-6 no `worker_ready` push | kept as is | documented: spawn returns ready synchronously |

### Examples
| # | Example (short) | Result | Evidence |
|---|---|---|---|
| 1 | Spawn CLI SIGKILLed before or after join → daemon reaps TUI and session, `spawn_abandoned`, name and slot freed, request-id replay returns failed | pass | `ex1` (old code fails: `robust-before`, `review-fixes-before`) |
| 2 | tmux missing; daemon gone after join; concurrent request-id / same name; non-exact kickoff ack | pass | `ex2` |
| 3 | Probe-in-flight delivery fenced; 7 s interrupt still completes; unreachable app-server / surviving process → exit 1 naming the step | pass | `ex3` |
| 4 | Pane loss → one `worker_exited`; `pane_alive` per pane; kickoff approval pushed while starting; silent turn not excused by the next turn | pass | `ex4` |
| 5 | Previous-release workers table migrates; full suite (70); live real Codex with daemon-side kill | pass | `ex5` (one live run hit the intermittent 0.159.2 Codex below and was correctly refused; the rerun passed) |

### Checks
| Check | Result | Exit | Last run (UTC) | Secs | Runs | Candidate | Command |
|---|---|---|---|---|---|---|---|
| spawn-dev | pass | 0 | 2026-10-28T10:20:48Z | 3 | 3 | STALE 14b10f9e6d71 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=unreachable test/spawn.test.mjs` |
| robust-before | FAIL | 1 | 2026-10-28T10:21:05Z | 52 | 1 | STALE a2ce26d7ee8d | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=abandon\\|spawn\ robust\\|in\ flight\\|slow\ native\\|unreachable\\|pane\ loss\\|during\ the\ kickoff\\|next\ turn\\|workers\ migration test/spawn.test.mjs test/queue.test.mjs` |
| build | pass | 0 | 2026-10-28T10:38:33Z | 1 | 3 | current | `npm run build` |
| typecheck | pass | 0 | 2026-10-28T10:38:34Z | 1 | 3 | current | `npx tsc --noEmit -p .` |
| ex1 | pass | 0 | 2026-10-28T10:38:35Z | 9 | 3 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=abandon test/spawn.test.mjs` |
| ex2 | pass | 0 | 2026-10-28T10:38:44Z | 10 | 3 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=spawn\ robust test/spawn.test.mjs` |
| ex3 | pass | 0 | 2026-10-28T10:38:54Z | 22 | 3 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=kill test/spawn.test.mjs` |
| ex4 | pass | 0 | 2026-10-28T10:39:16Z | 27 | 3 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=worker\ events test/spawn.test.mjs` |
| ex5-migration | pass | 0 | 2026-10-28T10:23:47Z | 0 | 1 | STALE 2705dc969200 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=workers\ migration test/queue.test.mjs` |
| tests | pass | 0 | 2026-10-28T10:23:47Z | 81 | 1 | STALE 2705dc969200 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t npm test` |
| ex5 | pass | 0 | 2026-10-28T10:41:26Z | 109 | 4 | current | `bash -c env\ TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t\ node\ --test\ --test-name-pattern=\'workers\ migration\'\ test/queue.test.mjs\ \&\&\ env\ TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t\ npm\ test\ \&\&\ node\ scripts/live-spawn.mjs` |
| review-fixes | pass | 0 | 2026-10-28T10:31:01Z | 3 | 1 | STALE a334a91be0d5 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=pane\ was\ recorded\\|previous-release\ record test/spawn.test.mjs` |
| review-fixes-before | FAIL | 1 | 2026-10-28T10:31:12Z | 3 | 1 | STALE 9dab98b015ab | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=pane\ was\ recorded\\|previous-release\ record test/spawn.test.mjs` |
| review-fixes-2 | pass | 0 | 2026-10-28T10:38:16Z | 3 | 1 | current | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=pane\ was\ recorded\\|previous-release\ record\\|untagged\ earlier test/spawn.test.mjs` |
| review-fixes-2-before | FAIL | 1 | 2026-10-28T10:38:31Z | 1 | 1 | STALE 5ea4c41cbbc0 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test --test-name-pattern=untagged\ earlier test/spawn.test.mjs` |

Source: .build/checks.log since aa36990 — 15 check name(s) ran, 0 listed but not run, 7 stale. Current candidate: 7d7e68976184.

The `*-before` FAIL rows are deliberate runs on pre-fix code (they must fail). This report, like the runs, excludes the owner's untracked `docs/suggestions/claude-subagent-codex.md`. `ex5` covers the stale `tests` and `ex5-migration` rows on the current candidate.

### Example changes since the brief
none

### Limitations
- **Unresolved review finding** (`src/spawn.ts:143`): `spawn --env AGENT_LINK_WORKER=<anything>` overrides the session's ownership tag. The daemon then refuses to kill that session as not its own, so an abandoned or failed spawn with that `--env` leaves its pane running. Every spawn without that exact variable is unaffected. The likely one-line fix is to refuse that name in `--env`, or pass the tag after the caller's variables. It wasn't applied because the lane allows one repair round after verification.
- **Untagged sessions are left alone.** Kill and reaping only remove a tmux session carrying the worker's `AGENT_LINK_WORKER` tag. Older records also accept their recorded pane or a session created within their spawn window. A same-named session from elsewhere is reported under `unconfirmed` and not touched.
- **Intermittent old Codex.** Through Superset's `codex` wrapper, a pane sometimes started Codex 0.159.2 (this build and the previous one). Spawn correctly fails it as `version_refused` and cleans up; `--codex-bin ~/.local/bin/codex` avoids the wrapper's lookup.
- From the previous build, still true:
  - real Codex reports background terminals with `osPid: null`, so kill relies on `turn/interrupt` + `terminate`;
  - the `CODEX_THREAD_ID` scan misses platform binaries;
  - event dedupe is in memory.
- The scope-read race fix has no race test (code-level only).
- Two `codex app-server --listen …/.build/live/steer-*` processes from an earlier build's check (pids 8970, 21997) may still be running; stop them with `kill 8970 21997`.

### Review
- `Review: BLOCK — 2 blocking finding(s) (codex, base aa36990; .build/review.md)`:
  - a CLI SIGKILLed between `new-session` and recording the pane left an unrecorded session;
  - previous-release records had no tmux binary to kill with.

  Fixed in db05d22: the session is recorded and tagged before it is created, and the daemon falls back to the caller's, its own, or the standard tmux.
- `Review verify: BLOCK — 1 unresolved (0 not fixed, 1 new from the fixes; codex, fixes 178d596..db05d22)`: untagged earlier records whose pane was gone kept their session. Fixed in 2909141: tagged records need the tag, and earlier records also match by spawn window.
- `Review verify: BLOCK — 1 unresolved (0 not fixed, 1 new from the fixes; codex, fixes 178d596..2909141; .build/review-verify.md)`: `--env AGENT_LINK_WORKER` overrides the tag. Left under Limitations.
