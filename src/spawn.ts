import { execFile, execFileSync } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { delimiter, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { call, privateDirectory } from './ipc.js';
import { stateDir, toolSocket } from './paths.js';
import { ensureDaemon } from './ensure.js';
import { processStart } from './peers.js';

/** A named spawn failure: printed as `{state: <name>, ...}`, after everything the spawn started is stopped. */
class Failure extends Error {
  constructor(readonly state: string, message: string, readonly extra: Record<string, unknown> = {}) { super(message); }
}
type Run = { code: number; stdout: string; stderr: string };
const run = (command: string, args: string[], timeout = 15_000) => new Promise<Run>(done =>
  execFile(command, args, { timeout, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) =>
    done({ code: error ? typeof (error as any).code === 'number' ? (error as any).code : 1 : 0, stdout: String(stdout), stderr: String(stderr) })));
const quote = (s: string) => `'${s.replaceAll("'", "'\\''")}'`;
const owner = (method: string, args: object = {}) => call(toolSocket(), { ...args, method });
const print = (value: unknown) => console.log(JSON.stringify(value, null, 2));

/** First executable on PATH, as the launcher's `command codex` finds it (inside Superset, Superset's wrapper). */
function which(name: string) {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!dir) continue;
    const file = join(dir, name);
    try { if (statSync(file).isFile()) { accessSync(file, constants.X_OK); return file; } } catch { /* next */ }
  }
}
function parse(argv: string[], values: string[], flags: string[] = [], repeated: string[] = []) {
  const options: Record<string, any> = {}; const positionals: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) { positionals.push(arg); continue; }
    const [key, inline] = arg.slice(2).split(/=(.*)/s, 2);
    if (flags.includes(key)) { options[key] = true; continue; }
    if (!values.includes(key) && !repeated.includes(key)) throw new Error(`unknown option --${key}`);
    const value = inline ?? argv[++i];
    if (value === undefined) throw new Error(`--${key} needs a value`);
    if (repeated.includes(key)) (options[key] ??= []).push(value); else options[key] = value;
  }
  return { options, positionals };
}
function seconds(value: string | undefined, fallback: number) {
  if (value === undefined) return fallback;
  const m = /^(\d+(?:\.\d+)?)(ms|s|m)?$/.exec(value);
  if (!m) throw new Error(`invalid duration: ${value} (use 90s, 2m or 500ms)`);
  return Number(m[1]) * (m[2] === 'ms' ? 1 : m[2] === 'm' ? 60_000 : 1000);
}

/** pid -> parent pid for every process, from one `ps` snapshot. */
function processes() {
  const table = new Map<number, number>();
  for (const line of execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).split('\n')) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (pid) table.set(pid, ppid);
  }
  return table;
}
function descendants(root: number, table = processes()) {
  const out: number[] = []; const queue = [root];
  while (queue.length) {
    const parent = queue.shift()!;
    for (const [pid, ppid] of table) if (ppid === parent && !out.includes(pid) && pid !== root) { out.push(pid); queue.push(pid); }
  }
  return out;
}
function ancestors(pid = process.pid, table = processes()) {
  const out: number[] = [];
  for (let p = table.get(pid); p && p > 1 && !out.includes(p); p = table.get(p)) out.push(p);
  return out;
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; } };
/** Commands Codex ran for this thread carry CODEX_THREAD_ID; `ps -E` shows it for non-platform binaries only. */
function threadProcesses(thread: string) {
  const out: number[] = []; const mark = `CODEX_THREAD_ID=${thread}`; const self = new Set([process.pid, ...ancestors()]);
  try {
    for (const line of execFileSync('ps', ['-A', '-E', '-ww', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n')) {
      const at = line.indexOf(mark);
      if (at < 0 || !/^(\s|$)/.test(line.slice(at + mark.length))) continue;
      const pid = Number(line.trim().split(/\s+/)[0]);
      if (pid && !self.has(pid)) out.push(pid);
    }
  } catch { /* best effort */ }
  return out;
}
/** SIGTERM each root's whole tree (children first), then SIGKILL what is left; returns what is still alive. */
async function stopTrees(roots: number[]) {
  const table = processes(); const all: number[] = [];
  for (const root of roots) if (alive(root)) for (const pid of [...descendants(root, table).reverse(), root]) if (!all.includes(pid)) all.push(pid);
  const signal = (s: NodeJS.Signals) => { for (const pid of all) try { process.kill(pid, s); } catch { /* already gone */ } };
  signal('SIGTERM');
  for (let i = 0; i < 30 && all.some(alive); i++) await sleep(100);
  if (all.some(alive)) { signal('SIGKILL'); for (let i = 0; i < 20 && all.some(alive); i++) await sleep(100); }
  return { stopped: all.filter(pid => !alive(pid)), alive: all.filter(alive) };
}

function tmuxCommand(socket?: string | null) {
  const bin = process.env.AGENT_LINK_TMUX_BIN ?? which('tmux');
  if (!bin) throw new Failure('launch_failed', 'tmux is not on PATH');
  const base = socket ? ['-S', socket] : process.env.AGENT_LINK_TMUX ? ['-S', process.env.AGENT_LINK_TMUX] : [];
  return (...args: string[]) => run(bin, [...base, ...args]);
}
const TRUST = /trust (?:this|the contents of this) (?:folder|directory)|folder access|allow codex to work in this folder/i;
const UPDATE = /update available|new version of codex|run .*to update/i;
/** The folder Codex's trust screen names: a whole line that is a path, or the rest of a "You are in <path>" line (spaces kept). */
export function trustPath(text: string, cwd: string) {
  const paths: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim().replace(/^[>›»]\s*/, '');
    const named = /^(?:You are (?:in|running Codex in)|Working in|Folder:)\s+(\/.*)$/i.exec(line)?.[1] ?? (line.startsWith('/') ? line : undefined);
    if (named) paths.push(named.trim().replace(/[.,:;]+$/, ''));
  }
  return paths.find(p => p === cwd) ?? paths.find(p => cwd.startsWith(`${p}/`) || p.startsWith(`${cwd}/`)) ?? paths[0] ?? cwd;
}

/** Stop a worker everywhere it can still run: its turn and terminals (via the daemon), its command trees, TUI and pane. */
async function terminate(worker: any, state: 'killed' | 'failed', reason?: string) {
  const stop = await owner('worker.stop', { id: worker.id });
  const w = stop.worker;
  const roots = [...new Set([...stop.terminals.map((t: any) => t.osPid).filter(Boolean), ...(w.thread_id ? threadProcesses(w.thread_id) : [])])];
  const commands = await stopTrees(roots);
  const tmux = tmuxCommand(w.tmux_socket);
  let tui: any = null;
  if (w.pid) {
    // Never signal a reused pid: the TUI must still be the process that joined.
    tui = w.pid_start && processStart(w.pid) === w.pid_start ? { pid: w.pid, ...(await stopTrees([w.pid])) } : { pid: w.pid, stopped: [], alive: [], note: 'not running' };
  }
  let pane: any = null;
  if (w.tmux_session) {
    const current = await tmux('display-message', '-p', '-t', w.pane_id ?? `=${w.tmux_session}`, '#{pane_pid}');
    const leftovers = current.code === 0 && Number(current.stdout.trim()) === w.pane_pid ? await stopTrees([w.pane_pid]) : null;
    await tmux('kill-session', '-t', `=${w.tmux_session}`);
    const gone = (await tmux('has-session', '-t', `=${w.tmux_session}`)).code !== 0;
    pane = { session: w.tmux_session, gone, ...(leftovers ? { processes_stopped: leftovers.stopped } : {}) };
  }
  const closed = await owner('worker.killed', { id: w.id, state, reason });
  const endpoints = w.endpoint_id ? await owner('endpoints', { include_left: true }) : [];
  return {
    name: w.name, via: stop.via, interrupted: stop.interrupted, ...(stop.interrupt_error ? { interrupt_error: stop.interrupt_error } : {}),
    terminals: stop.terminals, commands_stopped: commands.stopped, commands_alive: commands.alive, tui, pane,
    endpoint_left: w.endpoint_id ? !endpoints.find((e: any) => e.id === w.endpoint_id)?.joined : null,
    dropped: stop.dropped, worker: closed,
  };
}
const ready = (w: any) => ({ state: w.state, name: w.name, endpoint_id: w.endpoint_id, thread_id: w.thread_id, pid: w.pid,
  tmux_session: w.tmux_session, tmux_socket: w.tmux_socket, pane_id: w.pane_id, cwd: w.cwd, worktree: w.worktree, branch: w.branch,
  scope: w.scope, kickoff_turn_id: w.kickoff_turn_id, joined_ms: w.joined_ms, ready_ms: w.ready_ms, codex_bin: w.codex_bin,
  orchestrator: w.orchestrator, ...(w.reason ? { reason: w.reason } : {}) });

async function spawnCodex(argv: string[]) {
  const { options: o, positionals } = parse(argv, ['name', 'cwd', 'scope', 'worktree', 'model', 'effort', 'request-id', 'timeout',
    'orchestrator', 'hang-minutes', 'codex-bin'], ['json'], ['env']);
  if (positionals.join(' ') !== 'codex') throw new Error('usage: agent-link spawn codex --name <name> --cwd <dir> [--scope <owner scope name>] ...');
  if (typeof o.name !== 'string') throw new Error('--name is required');
  const base = resolve(o.cwd ?? process.cwd());
  if (!statSync(base, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`--cwd is not a directory: ${base}`);
  const timeout = seconds(o.timeout, 90_000);
  const env: string[] = o.env ?? [];
  for (const pair of env) if (!/^[A-Za-z_][A-Za-z0-9_]*=/.test(pair)) throw new Error(`--env needs K=V, got ${pair}`);
  const hang = o['hang-minutes'] === undefined ? undefined : Number(o['hang-minutes']);
  const codex = o['codex-bin'] ? resolve(o['codex-bin']) : which('codex');
  if (!codex) throw new Error('codex is not on PATH (or pass --codex-bin)');
  const worktree = o.worktree ? resolve(base, o.worktree) : undefined;
  const cwd = worktree ?? base;
  const proxy = await ensureDaemon();
  const status = await owner('status');
  let reserved;
  try {
    reserved = await owner('worker.reserve', { name: o.name, request_id: o['request-id'], cwd, worktree, scope: o.scope,
      orchestrator: o.orchestrator, ancestors: o.orchestrator ? undefined : ancestors(), hang_minutes: hang, codex_bin: codex });
  } catch (error) {
    // Refused before anything was launched: nothing to clean up.
    const code = String((error as any).code ?? '');
    const state = code === 'NAME_TAKEN' ? 'name_taken' : code === 'MAX_WORKERS' ? 'max_workers' : code.startsWith('SCOPE_') ? 'scope_refused' : undefined;
    if (!state) throw error;
    print({ state, name: o.name, code, reason: (error as Error).message }); return 1;
  }
  if (reserved.existing) { print(ready(reserved.worker)); return reserved.worker.state === 'ready' || reserved.worker.state === 'starting' ? 0 : 1; }
  let w = reserved.worker;
  const started = Date.now(); const tmux = tmuxCommand();
  let pane: { id: string; pid: number; socket: string } | undefined; let tail = '';
  try {
    if (worktree) {
      if (!statSync(worktree, { throwIfNoEntry: false })) {
        const add = await run('git', ['-C', base, 'worktree', 'add', '-b', `al/${w.name}`, worktree], 60_000);
        if (add.code) throw new Failure('launch_failed', `git worktree add failed: ${(add.stderr || add.stdout).trim()}`);
      }
      const branch = (await run('git', ['-C', worktree, 'rev-parse', '--abbrev-ref', 'HEAD'])).stdout.trim() || null;
      w = await owner('worker.update', { id: w.id, branch });
    }
    if (status.managed_backend) {
      const daemon = await run(codex, ['app-server', 'daemon', 'start'], 60_000);
      if (daemon.code) throw new Failure('launch_failed', `codex app-server daemon start failed: ${(daemon.stderr || daemon.stdout).trim()}`);
    }
    const dir = join(stateDir(), 'workers', w.id); await privateDirectory(dir);
    const kickoffFile = join(dir, 'kickoff.md'), launch = join(dir, 'launch.sh');
    await writeFile(kickoffFile, reserved.kickoff, { mode: 0o600, flag: 'wx' });
    // The update check is off: Codex otherwise stops on a menu whose Enter runs an installer. No notify override:
    // `-c notify=` would replace the owner's own notify hook.
    const args = [codex, '--remote', `unix://${proxy}`, '-C', cwd, '-c', 'check_for_update_on_startup=false',
      ...(o.model ? ['-m', o.model] : []), ...(o.effort ? ['-c', `model_reasoning_effort=${JSON.stringify(o.effort)}`] : [])];
    await writeFile(launch, `#!/bin/sh\n# agent-link spawn: worker ${w.name}\nexec ${args.map(quote).join(' ')} -- "$(cat ${quote(kickoffFile)})"\n`, { mode: 0o700, flag: 'wx' });
    const session = `al-${w.name}`;
    const created = await tmux('new-session', '-d', '-s', session, '-x', '200', '-y', '50', '-c', cwd, '-e', `PATH=${process.env.PATH ?? ''}`,
      ...env.flatMap(pair => ['-e', pair]), '-P', '-F', '#{pane_id} #{pane_pid} #{socket_path}', '/bin/sh', launch,
      // The new pane is the sequence's current target; keep it after an exit so its last screen can be reported.
      ';', 'set-option', '-p', 'remain-on-exit', 'on');
    if (created.code) throw new Failure('launch_failed', `tmux new-session failed: ${created.stderr.trim()}`);
    const [id, pid, socket] = created.stdout.trim().split('\n')[0].split(' ');
    pane = { id, pid: Number(pid), socket };
    w = await owner('worker.update', { id: w.id, tmux_session: session, tmux_socket: socket, pane_id: id, pane_pid: pane.pid });
    const at = tmuxCommand(socket);
    let bound = false;
    for (;;) {
      const capture = await at('capture-pane', '-p', '-J', '-t', pane.id, '-S', '-80');
      if (capture.code === 0) tail = capture.stdout;
      const info = await at('display-message', '-p', '-t', pane.id, '#{pane_dead} #{pane_dead_status}');
      if (info.code) throw new Failure('launch_failed', 'the tmux pane disappeared');
      const [dead, code] = info.stdout.trim().split(' ');
      if (dead === '1') throw new Failure('launch_failed', `Codex exited with status ${code || 'unknown'}`);
      if (!bound) {
        // Codex's trust prompt and update menu block the join; nothing here answers them.
        if (TRUST.test(tail)) throw new Failure('trust_prompt', 'Codex is asking whether to trust this folder; trust it yourself once, then spawn again', { path: trustPath(tail, cwd) });
        if (UPDATE.test(tail)) throw new Failure('update_menu', 'Codex stopped on its update menu');
        const tree = new Set([pane.pid, ...descendants(pane.pid)]);
        try {
          const refused = (await owner('candidates')).find((c: any) => c.harness === 'codex' && tree.has(c.pid) && c.code === 'UNTESTED_VERSION');
          if (refused) throw new Failure('version_refused', refused.reason, { code: refused.code });
          const joined = (await owner('endpoints')).find((e: any) => e.harness === 'codex' && e.joined && tree.has(e.pid));
          if (joined) { w = await owner('worker.bind', { id: w.id, endpoint_id: joined.id }); bound = true; }
        } catch (error) { if (error instanceof Failure || (error as any).code === 'NAME_TAKEN') throw error; /* daemon briefly unavailable */ }
      } else {
        try { w = (await owner('workers', { name: w.id }))[0] ?? w; } catch { /* retry */ }
        if (w.state === 'ready') break;
      }
      if (Date.now() - started > timeout) throw bound ?
        new Failure('ready_timeout', `joined but no READY ${w.name} answer within ${timeout / 1000}s`, { last_turn: w.last_turn }) :
        new Failure('join_timeout', `no Codex endpoint from this pane joined within ${timeout / 1000}s`);
      await sleep(250);
    }
    await at('set-option', '-u', '-p', '-t', pane.id, 'remain-on-exit');
    print(ready(w)); return 0;
  } catch (error) {
    const failure = error instanceof Failure ? error : new Failure((error as any).code === 'NAME_TAKEN' ? 'name_taken' : 'launch_failed', String((error as Error).message ?? error));
    let cleanup: any;
    try { cleanup = await terminate(w, 'failed', `${failure.state}: ${failure.message}`); }
    catch (e) { cleanup = { error: String(e) }; }
    print({ state: failure.state, name: w.name, reason: failure.message, ...failure.extra, pane_tail: tail.trimEnd().split('\n').slice(-15).join('\n'),
      cleanup: { tui: cleanup.tui ?? null, pane: cleanup.pane ?? null, commands_alive: cleanup.commands_alive ?? [], ...(cleanup.error ? { error: cleanup.error } : {}) } });
    return 1;
  }
}

async function kill(argv: string[]) {
  const { options: o, positionals } = parse(argv, [], ['json', 'remove-worktree']);
  if (positionals.length !== 1) throw new Error('usage: agent-link kill <worker> [--remove-worktree]');
  const [w] = await owner('workers', { name: positionals[0], all: true });
  if (!w) throw new Error(`no worker named ${positionals[0]}`);
  const report: any = await terminate(w, 'killed');
  if (w.worktree) {
    let action = 'kept';
    if (o['remove-worktree']) {
      const dirty = await run('git', ['-C', w.worktree, 'status', '--porcelain']);
      if (dirty.code || dirty.stdout.trim()) action = 'kept: not clean';
      else action = (await run('git', ['-C', w.worktree, 'worktree', 'remove', w.worktree])).code ? 'kept: git worktree remove failed' : 'removed';
    }
    report.worktree = { path: w.worktree, branch: w.branch, action };
  }
  print({ state: 'killed', ...report });
  return report.commands_alive.length || report.tui?.alive?.length || report.pane?.gone === false ? 1 : 0;
}

async function workers(argv: string[]) {
  const { options: o } = parse(argv, ['name'], ['json', 'all']);
  const rows = await owner('workers', { ...(o.name ? { name: o.name } : {}), all: o.all === true });
  for (const w of rows) {
    w.pane_alive = w.tmux_session ? (await tmuxCommand(w.tmux_socket)('has-session', '-t', `=${w.tmux_session}`)).code === 0 : false;
  }
  print(rows); return 0;
}

/** `spawn`, `kill`, `workers` and `escalations`: clean JSON on stdout, exit 1 on a named failure. */
export async function workerCommand(command: string, argv: string[]) {
  if (command === 'spawn') return spawnCodex(argv);
  if (command === 'kill') return kill(argv);
  if (command === 'workers') return workers(argv);
  if (command === 'escalations') { parse(argv, [], ['json']); print(await owner('escalations')); return 0; }
  throw new Error(`unknown command: ${command}`);
}
