# Spawned Codex workers

`agent-link spawn codex` lets one session (normally Claude Code, from its shell) start visible Codex
TUIs in tmux and direct them only over agent-link. The worker is a normal joined Codex endpoint:
the orchestrator addresses it by name with SendMessage (Claude) or the MCP `send` tool. Nothing is
typed into the pane: there is no `tmux send-keys`, and agent-link never answers trust or approval prompts.

```sh
node dist/cli.js spawn codex --name w1 --cwd ~/Projects/app --scope app-refactor --json
node dist/cli.js workers --json
node dist/cli.js escalations --json
node dist/cli.js kill w1 --json
```

## spawn

```
spawn codex --name <name> --cwd <dir> [--scope <owner scope name>] [--worktree <path>] [--env K=V]...
    [--model M] [--effort E] [--request-id <id>] [--timeout 90s] [--orchestrator <endpoint>]
    [--hang-minutes 20] [--codex-bin <path>] --json
```

The steps, in order:

1. **Reserve** (daemon): validate the name (`a-z 0-9 -`, up to 32), refuse a name used by a live
   worker or a joined session (`name_taken`), refuse a 9th live worker (`max_workers`; `workers.max`
   in `config.json`), resolve the scope (below), and work out the orchestrator. A repeated
   `--request-id` returns the existing worker and never starts a second one.
2. **Worktree** (optional): `--worktree <path>` uses that path as the cwd. A missing path is created
   with `git worktree add -b al/<name>`. Codex asks to trust every fresh worktree path, so expect
   `trust_prompt` until the owner has trusted it once.
3. **Launch**: `codex app-server daemon start` (only when the daemon uses the managed app-server),
   then a detached tmux session `al-<name>` (200×50, in the cwd, with the caller's `PATH` and any
   `--env`) running `<state>/workers/<id>/launch.sh`:
   `exec codex --remote unix://<proxy> -C <cwd> -c check_for_update_on_startup=false [-m M]
   [-c model_reasoning_effort="E"] -- "$(cat kickoff.md)"`.
   - `codex` is the first `codex` on `PATH`, the same binary the launcher's `command codex` runs.
     Inside Superset that is Superset's wrapper, with its hook flags. `--codex-bin` overrides it,
     and the output reports `codex_bin`.
   - The update check is off because Codex otherwise stops on a menu whose Enter runs an installer.
   - `notify` is never set: `-c notify=…` would replace the owner's own notify hook.
4. **Bind**: wait for a joined Codex endpoint whose `pid` is the pane's process or one of its
   descendants. Never bind by timing, cwd or name. The endpoint is then renamed to `<name>` (pinned).
5. **Ready**: wait for the kickoff turn to complete with an answer containing `READY <name>`. The
   first `idle` doesn't count: Codex reports idle while its MCP servers are still loading.

On success it prints one JSON object and exits 0:
`{state:"ready", name, endpoint_id, thread_id, pid, tmux_session, tmux_socket, pane_id, cwd, worktree,
branch, scope:{path, sha256}, kickoff_turn_id, joined_ms, ready_ms, codex_bin, orchestrator}`.

### Named failures

These exit 1 and print `{state, name, reason, pane_tail, cleanup}`. Everything the spawn started
(the turn and commands via the app-server, the TUI process tree, the tmux session) is stopped first,
and the worker record becomes `failed`.

| state | meaning |
|---|---|
| `trust_prompt` | Codex shows "Folder access / Trust this folder?". `path` is the folder it names. Trust it yourself once; agent-link never answers it. |
| `update_menu` | Codex stopped on its update menu. |
| `version_refused` | The proxy refused the TUI as `UNTESTED_VERSION` (the `candidates` row for this pane's pid). |
| `join_timeout` | No endpoint from this pane joined within `--timeout`. |
| `ready_timeout` | Joined, but no `READY <name>` answer within `--timeout`; `last_turn` shows what it said. |
| `launch_failed` | tmux, `git worktree`, `codex app-server daemon start` failed, or Codex exited. |
| `name_taken`, `max_workers`, `scope_refused` | Refused before anything was launched. |

## Owner scope files

The kickoff is a user turn, and whoever writes it is "the user" to Codex. Probe C3 showed that
scope given there lets the worker act on in-scope peer requests, while it still refuses peers who
claim more. So the caller never writes it:

- The kickoff is agent-link's fixed standing instructions plus, with `--scope <name>`, the contents
  of `<scopes>/<name>.md`. `<scopes>` is `scopes` in the **daemon's** `config.json`, default
  `~/.config/agent-link/scopes`. The daemon reads and hashes the file, so the caller's environment
  can't redirect it.
- Only a bare name is accepted. Refused (`scope_refused`): inline text, paths, `..`, symlinks,
  files or directories not owned by you or writable by group or others, files over 16 KiB, and
  missing files.
- The worker record and spawn output carry `scope.path` and `scope.sha256`.
- To keep Claude from writing scopes itself, add a Claude Code `permissions.deny` rule for edits
  under that directory. agent-link offers no way around it.

## Names, status and events

- **Pinned names.** A Codex endpoint keeps the first name it joined with (or the name spawn pinned)
  across rejoins and Codex's own thread titles. Before this, a daemon restart renamed `codex-ce132886`
  to its auto-title "Reply with READY". Claude's stub follows a rename, so addresses keep working.
- **`workers --json`** (add `--all` for ended ones, `--name` for one): `name, state, endpoint_id,
  thread_id, pid, pid_alive, pane_alive, activity, busy_since, last_turn_completed_at, last_turn,
  pending_messages, waiting_on_human{waiting, what[]}, scope, cwd, worktree, branch, tmux_session,
  pane_id, orchestrator`. `activity` is agent-link's own: Claude's ListAgents shows Codex workers as
  idle while they are busy, and `notify_when_idle` doesn't work on Codex stubs.
- **Pushed events.** The orchestrator is the joined Claude/Pi endpoint whose pid is an ancestor of
  the spawn CLI, or `--orchestrator`. It receives one-line notifications from `agent-link`, each
  starting with `[agent-link worker event]`:
  - `worker_waiting_on_human`: an approval or user-input request is open in the TUI, with the
    `tmux attach` command.
  - `worker_turn_completed_without_answer`: a turn ended without a message to the orchestrator,
    for example a question.
  - `worker_suspect_hang`: busy with no native events for `--hang-minutes`.
  - `worker_exited`: the TUI died outside `kill`.

  Each fires once per request or turn. At most 6 a minute go to each orchestrator; the rest collapse
  into one "run `agent-link workers`" line. `ready` is not pushed, because spawn already returns it.
- **Owner escalation.** `waiting_on_human` also posts a macOS notification ("<name> needs you"). Set
  `"workers": {"notify_owner": false}` to turn it off. `escalations --json` lists every open one with
  its wait time and attach command. agent-link still never answers approvals.
- **No silent expiry.** A message queued to a joined worker that is busy waits for the turn to end
  (no 10-minute expiry). Any message that does expire or fail sends its sender a delivery notice.

## kill

`kill <name> [--remove-worktree] --json`. Killing tmux alone doesn't stop the work: with `--remote`,
tool commands run inside the shared app-server (probe D). The order is:

1. Drop queued messages to the worker (`failed`, "worker killed by owner", with a notice to each sender).
2. Interrupt the running turn (`turn/interrupt {threadId, turnId}`) and terminate each
   `thread/backgroundTerminals` entry, through the worker's own TUI connection, or through a
   direct app-server connection if the TUI is already gone.
3. Stop leftover command process trees: listed `osPid`s, plus processes that show
   `CODEX_THREAD_ID=<thread>` in `ps -E`. macOS hides the environment of platform binaries such
   as `/bin/sh`, so this catch is partial; steps 2 and 3 together stopped the live check's shell loop.
4. Stop the TUI process tree (only if the pid's start time still matches), then the pane's
   remaining processes, then `tmux kill-session`.
5. Mark the endpoint left. Open requests to it become `unanswered`, with a notice to the sender.
6. Worktree: kept by default. `--remove-worktree` removes it only if `git status` is clean.

It prints what it confirmed: `interrupted`, `terminals`, `commands_stopped`, `commands_alive`,
`tui`, `pane.gone`, `endpoint_left`, `dropped`, `worktree`. It exits 1 if anything is still alive.

## Not included

- A pre-trusted worktree slot pool, and `scope approve`.
- `respawn`.
- Send receipts on the Claude → stub leg (Claude Code produces SendMessage's result; use `trace <id>`).

## Checks

`test/spawn.test.mjs` runs all of this offline: a real daemon, real tmux on an isolated socket, the
real CLI, a fake app-server and a fake `codex` TUI (`test/fixtures/codex-tui/codex`).
`node scripts/live-spawn.mjs` runs it against the real installed Codex, with its own app-server,
daemon and tmux server.
