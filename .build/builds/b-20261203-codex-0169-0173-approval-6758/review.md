## Blocking
- F1 [boundary] BRIEF.md:42 — Examples and exclusions changed without the required owner-reason entry under Decisions, which still says “none.” The owner receives 0.173 admission despite the unchanged “If any live check fails, stop and report rather than admit” constraint. Observed: brief diff, failing live evidence, and `src/admitted.ts:7`; the findings document references a nonexistent D1.
- F2 [boundary] scripts/live-same-as.mjs:23 — The new harness writes directories and executable symlinks outside the project root under the OS temporary directory. The only authorized external write is saving protocol surfaces. Inferred unambiguously from `mkdtempSync(tmpdir())`, `mkdirSync`, and `symlinkSync` at lines 23–26.

## Limitations
- Resume/fork and the remaining lifecycle steps have no passing live evidence; the documented comparison stops at shared failures.
- Full-suite and live results were inspected from captured evidence, not rerun during this read-only review.

## Checked
- Brief-commit-to-HEAD diff, append-only example preservation, admission implementation, and changed tests.
- Confirmed comparison rules and original live scripts are unchanged.
- Inspected ex4, ex6, ex8, ex9 logs, underlying live evidence, and findings document.
- Verified both saved surfaces match captured files and the saved-only next baseline is 0.173.0.
- Ran TypeScript `--noEmit`, admission/refusal/tested-version assertions, and `git diff --check`; all passed.

VERDICT: BLOCK