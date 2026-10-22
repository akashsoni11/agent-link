## Blocking
- none

## Limitations
- Large-message tests check payload lengths, not byte-for-byte equality.
- The TUI check records only exit codes; signal termination returns `null` and can escape its early-exit assertion.
- Runtime checks were not rerun in this read-only sandbox; their recorded results were reviewed.

## Checked
- Full diff since `6a9bc451afa3d3120afe61669d69956e5eb0a039`, brief, and check history.
- Both proxy receive limits and installed `ws` handling: `maxPayload: 0` disables the cap.
- Forwarding, binding, refusal, helper-thread logic, and excluded files remain unchanged.
- Large-message regression test and isolated live-check script.
- `tsc --noEmit`, both changed scripts’ syntax checks, and diff whitespace checks passed.

VERDICT: PASS