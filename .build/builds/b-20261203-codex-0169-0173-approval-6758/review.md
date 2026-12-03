## Blocking
- none

## Limitations
- Resume/fork completion and busy-queue retention remain unproven live, as explicitly accepted by D1 and example #8.
- The running agentlinkd needs a separate restart to use the new admission list; restarting it is excluded.
- Full-suite and live results were inspected from captured evidence, not rerun during this read-only review.

## Checked
- Diff since `447ee9ff949c`, including append-only examples, supersessions, and D1/D2.
- Confirmed comparison rules and existing live-check scripts are unchanged.
- Reviewed admission code, proxy tests, owner API expectations, and findings documentation.
- Inspected `ex8` logs, underlying evidence JSON, and read-only SQLite records: matching steps and failure causes; no candidate qualifying override.
- Inspected `ex4`, `ex6`, and `ex9` outputs, including 85 passing tests.
- Independently ran read-only assertions for admitted/refused versions, refusal wording, and `testedCodex`.
- Verified both saved protocol surfaces match project captures and saved-only baseline selection returns `0.173.0`.

VERDICT: PASS