## Blocking
- F1 [boundary] BRIEF.md:38 — Example 7 changes the acceptance contract without a recorded owner reason. D1 explicitly attributes the addition to the **builder**, based on an implied goal. Observed in the diff against the brief commit; this violates the review rule that the brief changes only on the owner’s word.
- F2 [boundary] scripts/tui-steady.mjs:126 — A refused test thread can remain in the owner’s history, violating the constraint requiring its archival. Inferred from the unambiguous cleanup path: line 119 closes the TUI; `src/codex.ts:60` clears its refusal candidates on disconnect; line 126 then reads those cleared candidates to collect thread IDs. The earlier `refused` snapshot retains the ID but is not used for archival. With no joined endpoint, no archive request is sent.

## Limitations
- Live checks and the full suite were not rerun during this read-only review; their recorded passing evidence was inspected.

## Checked
- Changes since `c32a19f3d8711a26baf97bfc37db34bcc3913ee0`, including brief history and constraints.
- Confirmed comparison rules, watcher implementation, and production delivery code are unchanged.
- Recorded ex1–ex7 outputs, native approval screen capture, watcher admission record, and admitted notification.
- Steady thread cleanup against proxy disconnect and candidate storage behavior.
- `node --test test/live-judge.test.mjs`: all four tests passed.
- TypeScript `--noEmit`, syntax checks for changed executable scripts, and `git diff --check`: passed.

VERDICT: BLOCK