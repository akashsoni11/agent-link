# Findings: model-made MCP calls from a Codex `--remote` TUI (2026-10-15, live validation)

The design's stated prerequisite (BRIEF open assumption 1, and Open item 5 in
[`findings-2026-10-15.md`](findings-2026-10-15.md)): does a model-made MCP call from a visible Codex
TUI attached to an app-server with `--remote` carry reliable thread and call metadata? Run with the
owner's approval for live validation (paid Codex turns in test-owned sessions, temporary harness
writes outside the repo, no persistent user-config edits). Codex CLI 0.162.1, model `gpt-5.6-terra`.

**Answer: yes.** Three model-made calls, from two concurrent visible `--remote` TUIs, each carried
Codex-set `_meta` with the right thread id and a distinct turn id and call id. Ids that the model
supplied in its arguments stayed in `arguments`. **New finding:** under `--remote`, a session's
working directory is the app-server's directory, not the TUI's, unless `-C` is passed.

Check: `build-check prereq-codex-remote-meta -- python3 -I spikes/verify_remote_meta.py spikes/evidence/2026-10-15-remote-meta-probe.jsonl`
(exit 0; recorded in `.build/checks.log`). The probe log is
[`spikes/evidence/2026-10-15-remote-meta-probe.jsonl`](../spikes/evidence/2026-10-15-remote-meta-probe.jsonl)
(scratch paths replaced with `<scratch>`).

## Setup

An isolated app-server on a scratchpad socket, with [`probe_mcp.py`](../spikes/probe_mcp.py)
attached by `-c` overrides only (no edit to `~/.codex/config.toml`, and the user's managed daemon
was not used for this part):

```bash
codex app-server --listen unix://<scratch>/cx.sock \
  -c 'mcp_servers.probe_r.command="python3"' \
  -c 'mcp_servers.probe_r.args=["-I","<repo>/spikes/probe_mcp.py","probe_r","<scratch>/probe.log"]' \
  -c 'mcp_servers.probe_r.default_tools_approval_mode="approve"'
```

Each TUI ran visibly in its own Superset pane through Superset's wrapper, as the design's launcher
does: `codex --remote unix://<scratch>/cx.sock '<prompt>'` (the wrapper added `--enable hooks
--dangerously-bypass-hook-trust`). Panes were read back with `superset terminals read`; the
follow-up turn was typed with `superset terminals send` (test driver only, standing in for the
human).

## Results

| Turn | TUI | What the model was told | `_meta.threadId` = turn-metadata `thread_id` | turn id | callId | Probe pid |
|---|---|---|---|---|---|---|
| 1 | A (`work`) | call `probe_r_whoami` with no arguments | `01a13ea8-7a24-…` | `01a13ea8-7aa4-…` | `exec-a370147b-…` | 86668 |
| 2 | A | call it again with arguments containing `_meta.threadId`, `_meta.callId`, `x-codex-turn-metadata.thread_id` and `threadId` all set to `SPOOFED-…` | `01a13ea8-7a24-…` (unchanged) | `01a13ea9-9275-…` (new) | `exec-1433d3b1-…` (new) | 86668 |
| 3 | B (`work2`), concurrent with A | call with no arguments | `01a13eaa-1872-…` | `01a13eaa-190d-…` | `exec-cbe26d7d-…` | 49772 |

- **Thread identity is the TUI's thread.** `thread/loaded/list` on the server listed exactly
  `01a13ea8-…` after turn 1 (preview = the TUI's prompt), then both thread ids after turn 3.
- **Spoofing stays in `arguments`.** In turn 2 the model passed the fake ids. Codex placed them
  verbatim under `arguments`, and its own `_meta` (sibling of `arguments`) still had the real ids. The
  `SPOOFED` string appears nowhere in `_meta`. The server must read identity only from top-level
  `_meta` and ignore anything in `arguments`.
- **TUI turns differ from exec only in the trigger.** `turn_trigger` is `"user"` (exec showed
  `"exec"`); `thread_source` is `"user"`. The `callId` still has the `exec-` prefix, so it is not
  an `exec`-mode marker.
- **One MCP server process per thread.** The server started a second probe (pid 49772) when
  thread B started, and each TUI's tool result named its own pid. Both were children of the
  app-server (pid 79283).
- **`progressToken` counts per server process** (1 and 2 in pid 86668), so it is not a global id.
- **Visible in the TUI.** Each pane showed `• Called probe_r.probe_r_whoami` and the result, with
  no approval prompt (the server entry was pre-approved).
- **No title-helper thread this time.** `thread/loaded/list` showed only the real threads, unlike
  the earlier managed-daemon runs. Not investigated.

## New: a `--remote` session runs in the server's directory unless `-C` is given

| Server started in | TUI pane cwd | Flags | Thread `cwd` (`thread/read` / `thread/list`) | Model's `pwd` |
|---|---|---|---|---|
| isolated server, `work` | `work2` (checked with `lsof` on the TUI process) | `--remote unix://…` | `work` | (not run) |
| managed daemon, `daemonA` (`codex app-server daemon start` run there) | `tuiB` | `--remote unix://` | — | `daemonA` (TUI header also showed `daemonA`) |
| managed daemon, `daemonA` | `~/Projects` | `--remote unix:// -C "$PWD"` | `/Users/tanujsharma/Projects` | `/Users/tanujsharma/Projects` |

**Consequence for the design.** The launcher function in the design (`daemon start`, then
`command codex --remote unix:// "$@"`) puts every session in the folder where the daemon first
started. Its shell commands and sandbox root are then in the wrong project, and so is the identity's
folder. The function must pass `-C "$PWD"` (unless the caller already passed `-C`/`--cd`). The
earlier FUNC2 test in `findings-2026-10-15.md` §4 did not show this because the daemon was started
from the same pane directory.

**Trust prompt with `-C`.** With `-C`, the TUI showed Codex's "Trust this folder? … Your trust
decision will be saved." for `<scratch>/tuiB`, and also for `/Users/tanujsharma/Projects/agent-link`,
although `/Users/tanujsharma/Projects`, `~` and `/` are all `trusted` in `~/.codex/config.toml`.
`~/Projects` itself (an exact entry) ran without a prompt. So under `--remote -C`, trust looked like
an exact-path match in this test. Answering the prompt writes to the user's config, so I closed those
panes without answering. Unverified: whether the same prompt appears without `--remote`, and
whether trust inheritance is intended. For the launcher, the first `codex` in a new project folder
will show this prompt once. That is the user's own consent step; agent-link must not answer it.

## Not established here

- `default_tools_approval_mode = "approve"` as a `config.toml` line (still only tested as `-c`).
- What an unapproved MCP tool looks like in a `--remote` TUI (prompt or refusal).
- What the "⚠ 1 warning · f2 to view" shown in every TUI pane says. Not opened, because opening it
  needs a function key and the test driver sends only text.
- `resume`/`fork` under the function, attached-window counts, and Grok liveness (Open items 2–4 in
  `findings-2026-10-15.md`).

## Cleanup

All six test panes closed. The managed daemon, which these tests started (it was not running
before), was stopped with `codex app-server daemon stop`, and the isolated server was killed; no
probe or app-server processes from these tests remain. Rollout files for the test threads remain
under `~/.codex/sessions/2026/10/15/`, as Codex writes them for every session. Two trust prompts
were left unanswered, so `~/.codex/config.toml` was not changed.
