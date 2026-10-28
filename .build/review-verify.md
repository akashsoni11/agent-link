## Findings
- [FIXED] In-flight request expires unanswered — `src/router.ts:160` skips pending submissions; delivery refreshes the open request’s deadline. The regression test passes, including explicit reply closure, and fails on `3ceff56`.
- [FIXED] Completion before steer acknowledgement forwards mixed output — `src/codex.ts:261` marks the owned turn unclean before sending. The delayed-acknowledgement proxy test passes and fails on `3ceff56`.

## New problems from the fixes
- [regression] src/codex.ts:261 — A refused steer also permanently suppresses the original turn’s clean automatic answer, although no peer input was accepted. An isolated WebSocket reproduction forwards “clean original answer” and marks the request `answered` on `3ceff56`; on `184e311`, it forwards nothing and leaves the request `open`.

VERDICT: BLOCK