## Findings
- [NOT FIXED] Watcher runs can overlap — `src/codex-watch.ts:126–128`: deterministic in-memory interleaving of the compiled lock code reproduced two successful holders. A reads a stale PID; B replaces the stale lock and acquires; A renames B’s live lock aside; C acquires; A’s restoration fails with EEXIST. B and C both remain active. The empty-file window is fixed, but mutual exclusion still fails.

## New problems from the fixes
- none

VERDICT: BLOCK