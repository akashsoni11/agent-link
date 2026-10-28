## Blocking
- [broken-example #1] src/router.ts:226 — A busy-held request can arrive already marked `unanswered`: if submission crosses its deadline, `expire()` closes it while in flight; delivery refreshes the deadline without reopening it. An in-memory Router reproduction produced `delivered`, `unanswered`, a fresh deadline, and an explicit reply that did not close the request.
- [broken-example #2] src/codex.ts:262 — Steering marks the owned turn unclean only after acknowledgement, and skips completed turns. Completion before that response can therefore auto-forward the final answer. Reproduced through the real WebSocket proxy with a delayed fake-upstream acknowledgement: the steered message became `delivered`, while the original request became `answered` with “mixed output” automatically forwarded.

## Limitations
- The live TUI check was assessed from saved evidence, without rerunning it.
- Schema comparison used saved surfaces; installed-binary hidden-subcommand checks were skipped.

## Checked
- Brief history and complete diff since `d598bfc`; success examples remain unchanged.
- Router, store, proxy, daemon configuration, comparison script, and added tests.
- `npm test`: all 39 tests passed.
- TypeScript `--noEmit`: passed; relevant compiled files match source.
- Codex 0.164.0 → 0.165.0 saved-surface comparison: passed.
- Saved live steering evidence and TUI captures.
- Deadline-crossing and steer-response-order reproductions; temporary proxy fixtures cleaned up.

VERDICT: BLOCK