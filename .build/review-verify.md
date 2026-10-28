## Findings
- [FIXED] Abandoned spawn leaks its unrecorded tmux session — `src/spawn.ts:141` records session/socket before creation and adds a worker tag; daemon cleanup recognizes that tag without pane metadata. The added pre-pane-recording abandonment test passed.
- [FIXED] Previous-release workers lack a tmux binary for cleanup — `src/workers.ts:207` now falls back to the CLI-supplied binary, daemon PATH, and standard locations. The previous-release kill test and migration check passed.

## New problems from the fixes
- [regression] src/workers.ts:213 — Untagged workers created before this fix cannot have their surviving session killed after their recorded pane disappears, even with `tmux_bin` recorded. An isolated comparison with real tmux and in-memory stores confirmed `178d596` removed the session with no unconfirmed steps; `db05d22` returned `gone: false`, reported “not this worker’s session,” and left it running.

VERDICT: BLOCK