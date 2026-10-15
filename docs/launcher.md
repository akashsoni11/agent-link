# Launcher and install templates

`src/install.ts` renders the files a user installs to put Codex and Grok on the agent-link network.
Rendering is pure: `templates()` reads no files and writes nothing. Installing any of them is an
owner action; agent-link never edits `~/.codex/config.toml`, `~/.grok/config.toml`, `~/.zshrc`,
LaunchAgents or Superset scripts itself.

## API

```ts
import { templates, codexPassthrough, launchdLabel, codexServerName } from './install.js';
templates(projectRoot: string, stateDirectory: string): Record<string, string>  // file name -> content
```

Both arguments must be absolute (relative paths throw). The Node binary is the one running the
call (`process.execPath`); regenerate after moving the checkout or upgrading Node.

| File | Install as | What it does |
|---|---|---|
| `codex-mcp.toml` | append to `~/.codex/config.toml` | `[mcp_servers.agent-link]`: absolute Node + `<root>/dist/mcp.js`, `AGENT_LINK_STATE` in `env`, `default_tools_approval_mode = "approve"` on this server only |
| `grok-config.toml` | merge into `~/.grok/config.toml` | `[cli] use_leader = true`, with the accepted risk R-1 spelled out: no sandbox profile, Grok's own `permission_mode` (always-approve in the tested setup) |
| `local.agent-link.daemon.plist` | `~/Library/LaunchAgents/`, then `launchctl bootstrap gui/$UID …` | runs `node <root>/dist/daemon.js` with `RunAtLoad`, `KeepAlive`, `ThrottleInterval 10`, `AGENT_LINK_STATE`, a `PATH` that finds `codex`/`grok`, and logs to `<state>/agentlinkd.log`. Create the state directory (mode 0700) first: launchd opens the log before starting the daemon |
| `agent-link-codex.zsh` | `source` it from `~/.zshrc` | defines `agent_link_codex` and `codex` (below) |
| `superset-preset.json` | `superset scripts add --name … --command agent_link_codex --execution-mode split-pane` | a Superset script that runs `agent_link_codex`; it fails visibly ("command not found") if the zsh file isn't sourced, instead of silently starting an off-network Codex |

## The Codex launcher

For a TUI launch (bare `codex`, a prompt, `resume`, `fork`):

1. `command codex app-server daemon start`. On failure it prints Codex's output and returns that
   exit status; nothing else runs.
2. `AGENT_LINK_STATE=<state> <node> <root>/dist/cli.js ensure`. On failure, or if it doesn't print
   exactly one absolute path, it returns non-zero; Codex is not started.
3. `command codex … --remote unix://<proxy> [-C "$PWD"] …`, returning Codex's exit status.
   `command codex` still resolves to Superset's wrapper inside Superset.

Argument rules:

- `--remote` and `-C` go **after** `resume`/`fork`, and before everything else for a bare or prompt
  launch. Options before the subcommand stay where they were.
- `-C "$PWD"` is added unless the caller passed `-C`/`--cd` in any form (`-C dir`, `-Cdir`,
  `--cd dir`, `--cd=dir`), before or after the subcommand. Under `--remote`, Codex otherwise runs
  in the daemon's folder (`findings-2026-10-15-remote.md`). The first launch in a new folder shows
  Codex's own folder-trust prompt; that is the user's consent step and nothing answers it.
- Values of options are never mistaken for subcommands or `-C` (`-m resume`, `-c x=-C`). `-i`
  consumes following non-option words, as Codex does. Anything after `--` is a prompt.
- Passed through unchanged, with no daemon start or ensure: every non-TUI subcommand in
  `codexPassthrough` (Codex 0.162.1's documented list plus the hidden `responses-api-proxy`,
  `stdio-to-uds`, `execpolicy` and the `cloud-tasks` alias), `-h`/`--help`/`-V`/`--version` anywhere before `--`,
  and any call that already names `--remote` or `--no-daemon`.
- No permission, approval or sandbox option is ever added or removed; the caller's are kept.

## Integration contract for the CLI (parent-owned)

- `agent-link ensure` (`node <root>/dist/cli.js ensure`): honour `AGENT_LINK_STATE`; start
  agent-linkd if it isn't running (or confirm the launchd one is) and its Codex native proxy is
  listening; print **only** the proxy's absolute socket path and a newline on stdout; on any failure
  print the reason on stderr and exit non-zero. The launcher passes the exit status through.
- The proxy socket path must not contain a newline. The TUI connects to `unix://<proxy>`, never to
  the backend daemon socket.
- An `install` command (if added) should write `templates(root, state)` into a directory and
  print the owner actions above, not perform them.

## What the checks prove

`test/install.test.mjs` runs the generated launcher in real zsh 5.9 against fixture `codex` and
`dist/cli.js` executables (paths containing `'`, `"`, `$`, backticks, `\`, `&`, `<`), parses the
TOML with Python's `tomllib` and the plist with `plutil`, and checks that rendering creates no
files. `test/install-mutations.py` confirms the tests fail when the launcher's key rules are
broken. These prove argv construction and failure handling only. They don't prove that Codex
resumes or forks the right session under `--remote`, that the proxy works, or that the config
files are accepted by Codex, Grok or launchd at runtime; those need live checks.
