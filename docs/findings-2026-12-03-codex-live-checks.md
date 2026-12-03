# Findings: fixing the Codex live checks (2026-12-03)

The three live checks the watcher runs (`tui-steady.mjs --joins`, `live-codex.mjs --lifecycle`,
`live-codex.mjs --resume-fork`) failed on every Codex release on this machine, including the admitted 0.167.2
([`findings-2026-12-03-codex-0169-0173.md`](findings-2026-12-03-codex-0169-0173.md)). They pass again on 0.173.0
and 0.167.2 after the changes below. agent-link's own code is unchanged.

## Cause 1: an untrusted hook stops every TUI before it opens its thread

`~/.codex/hooks.json` gained a `PermissionRequest` hook on 2026-12-01. It has no `trusted_hash` under
`[hooks.state]` in `~/.codex/config.toml`, so every Codex TUI stops on a startup dialog before it opens (or
resumes) its thread:

```
Hooks need review
1 hook is new or changed.
› 1. Review hooks   2. Trust all and continue   3. Continue without trusting (hooks won't run)
enter confirm · esc skip
```

A tap between a TUI and the daemon shows it: the TUI sends `initialize`, `config/read`, `model/list` and
`hooks/list`, then waits. Pressing Esc sends `thread/start` within 40 ms. An earlier reading that Codex now opens
threads lazily on the first message was wrong.

This also affects the owner's own sessions: each new Codex window waits on that dialog, and joins agent-link only
after it is answered. Trusting or removing the hook (Codex: review hooks) ends that; it is the owner's choice.

Fixes in the checks, none of which store a trust decision (`[hooks.state]` hashes equal before and after):
- `live-codex.mjs` runs its isolated app-server and every test TUI with `-c features.hooks=false`, so the owner's
  hooks (memac, Superset notify) do not run for test sessions either.
- `tui-steady.mjs` talks to the owner's app-server over `--remote`, where hooks come from the server and a TUI
  flag cannot turn them off. It answers the dialog with Esc ("skip") when it appears and records `hooksDialog`.
  Esc sent the moment the dialog draws made Codex exit ("timed out discarding buffered terminal input") in 2 of 3
  runs; waiting 1.5 s first passed 5 of 5.

## Cause 2: a busy agent reads its own inbox

In `--lifecycle`, while the recipient's shell call waits on native approval, the agent reads the queued second
request itself through the MCP `inbox` tool (attempt outcome `inbox`, no native turn). agent-link made no
delivery attempt; the check expected the message to stay `queued`. `scripts/live-judge.mjs` now judges that step:
any attempt other than `inbox` (a push by agent-link, delivered or not) fails; still queued with no attempt, or
read by the recipient through `inbox`, passes (`test/live-judge.test.mjs`). The end of the check accepts either
path and judges the final trace again.

## Other changes

- Resume and fork panes, and the steady check, get a short first message, so each session does real work through
  the proxy. Whether a resumed TUI re-binds without one, now that the dialog is out of the way, was not tested.
- The steady check's message makes one read-only model turn on the owner's app-server (`--sandbox read-only
  --ask-for-approval never`); its test thread is archived on the daemon before any assertion runs, and the check
  verifies it is listed among archived threads.
- `live-codex.mjs` saves every open pane's screen into the evidence directory when a step fails
  (`screen-fail-<n>.json`); that is how the dialog was found.
- `watch-e2e.mjs` takes `--candidate` and `--baseline`, since its default releases are no longer installed.
