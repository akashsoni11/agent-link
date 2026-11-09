# Findings: admitting Codex 0.167.0 (2026-11-06)

Codex updated both installs to 0.167.0. The watcher stopped at `compare` with `needs-owner`
("differs from 0.166.0: UserInput changed"), so every Codex session showed in Not Joined as
"Codex 0.167.0 is outside the tested … range".

## What changed

`node scripts/compare-codex.mjs 0.166.0 0.167.0`: the only relied-upon difference is one variant of
`UserInput`. `audio` used to require `url`, and now takes either `url` or `fileId` (the same change
0.164 made to `ThreadItem` `imageGeneration`). agent-link only sends `UserInput` text
(`turn/start` and `turn/steer` send `[{ type: 'text', text }]`), and that variant didn't change.

Additive elsewhere: client request `thread/guardianReview`, notification `thread/section/changed`,
optional `InitializeCapabilities.requiredHumanApproval`, `ThreadSampleParams.interruptOnCancel`,
`OtelRequirements.log_sse_deltas`, plus the `ContentItem` `input_audio` `fileId` alternative. Server
requests and launcher subcommands are identical.

## Rule change

`UserInput` now follows the rule `ThreadItem` already had: only the variant agent-link uses (`text`)
has to stay identical. Other variants may change, but none may be removed. Rechecked: 0.162.1→0.163.0,
0.164.0→0.165.0, 0.165.0→0.166.0 and 0.166.0→0.167.0 pass. 0.154.0→0.164.0 still fails
(`MessagePhase` changed, rollback definitions removed). `test/compare-codex.test.mjs` covers both
union rules on synthetic surfaces.

Admission then went through the watcher's usual steps (`--reset 0.167.0`, then one run with the live checks).
