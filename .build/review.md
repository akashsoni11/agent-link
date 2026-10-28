## Blocking

- [broken-example #4] src/spawn.ts:253 — After a worker name is reused, `kill w1` selects the oldest record and targets its old thread. In-memory reproduction selected `old-thread`, leaving the current worker `ready` and its queued message `queued`.
- [broken-example #5] src/workers.ts:281 — Completion events disappear when another turn completes during the two-second grace period; `src/codex.ts:236` overwrites the previous completion. Reproduction with two unanswered turns completing 800 ms apart emitted only the second turn’s notification, below the rate limit.
- [broken-example #2] src/spawn.ts:108 — Trust-prompt paths containing spaces are truncated. Running the actual parser against `You are in /project/with spaces/work` returned `/project/with`, violating the exact-path requirement.

## Limitations

- Full integration and live Codex checks were assessed from saved evidence, without rerunning them.

## Checked

- Complete diff since `ae4425b0451a0f9c931d6c5b7dff145077e07d43`; BRIEF.md is byte-for-byte unchanged.
- Spawn, kill, worker events, scope validation, naming, stubs, routing, and added checks.
- TypeScript `--noEmit` and `git diff --check`: passed.
- Relevant compiled modules match their sources.
- Read-only, in-memory reproductions of all three findings.
- Saved live evidence: READY, PONG, stopped tick loop, and trust-prompt cleanup.
- Working tree remains clean.

VERDICT: BLOCK