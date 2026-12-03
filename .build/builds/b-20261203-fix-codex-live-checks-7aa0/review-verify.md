## Findings
- F1 [NOT FIXED] Example 7 lacks recorded owner authorization — `BRIEF.md:38` still attributes the change to the builder; the added disposition at line 42 defends the change and proposes seeking acceptance, but records no owner decision.
- F2 [FIXED] Refused thread IDs survive disconnect for archival — `scripts/tui-steady.mjs:115` saves joined and refused IDs in `seen` before closing the TUI; lines 128–129 archive that retained set despite `src/codex.ts:60` clearing candidates on disconnect.

## New problems from the fixes
- none

## Limitations
- Verification used the repair diff and cleanup code path; `node --check scripts/tui-steady.mjs` passed. Live checks were not rerun because they write outside a temp directory and change daemon thread history.


## Finding ledger
- F1 [boundary] [NOT FIXED] BRIEF.md:38 — Example 7 changes the acceptance contract without a recorded owner reason. D1 explicitly attributes the addition to the **builder**, based on an implied goal. Observed in the diff against the brief commit; this violates the review rule that the brief changes only on the owner’s word.
- F2 [boundary] [FIXED] scripts/tui-steady.mjs:126 — A refused test thread can remain in the owner’s history, violating the constraint requiring its archival. Inferred from the unambiguous cleanup path: line 119 closes the TUI; `src/codex.ts:60` clears its refusal candidates on disconnect; line 126 then reads those cleared candidates to collect thread IDs. The earlier `refused` snapshot retains the ID but is not used for archival. With no joined endpoint, no archive request is sent.

VERDICT: BLOCK
