## Findings
- [FIXED] Busy-held request closes during submission — `expire()` now skips pending attempts; delivery refreshes the open request’s deadline. The regression test passes, including explicit reply closure, and fails on `3ceff56`.
- [FIXED] Completion before steer acknowledgement auto-forwards mixed output — `steers` blocks completion forwarding until acknowledgement; accepted steering marks the captured turn unclean. The delayed-acknowledgement proxy test passes and fails on `3ceff56`; refused steering still preserves clean answers.

## New problems from the fixes
- [broken-example #2] src/codex.ts:241 — A delayed `turn/start` response overwrites a newer active turn learned from events, causing steering to target the completed turn and leave the message queued — isolated WebSocket reproduction returned `expectedTurnId: old-turn`, state `queued` on `2e23cc4`; the same reproduction used `new-turn` and delivered on `3ceff56`. [Reproduction](/tmp/al-verify-g76rhph2/test/active-race.mjs:12).

VERDICT: BLOCK