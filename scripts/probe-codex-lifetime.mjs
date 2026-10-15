// Live lifecycle experiment, not an exN acceptance check. Uses only a test-owned server/pane.
// Protects the independent native contract: an MCP process must not be mistaken for a visible TUI.
// Unlike core fixtures, this observes real server/thread/process state after closing a real pane.
import { RPC } from '../dist/rpc.js';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync, openSync, closeSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
const root = process.cwd();
const run = resolve('.build/live', `lifetime-${Date.now()}`); mkdirSync(run, { recursive: true, mode: 0o700 });
// Socket pathname must fit Darwin's short sockaddr_un limit.
const socket = resolve('.build/live', `cx-${process.pid}.sock`);
const log = join(run, 'mcp.jsonl'); const events = [];
const note = (event, data = {}) => { const row = { time: new Date().toISOString(), event, ...data }; events.push(row); console.log(JSON.stringify(row)); writeFileSync(join(run, 'result.json'), JSON.stringify(events, null, 2)); };
const cli = (...args) => JSON.parse(execFileSync('superset', [...args, '--json'], { encoding: 'utf8', timeout: 30_000 }));
const workspace = cli('workspaces', 'list', '--local').find(w => w.worktreePath === root)?.id;
assert.ok(workspace, 'current repository needs a visible Superset workspace');
const quote = s => `'${s.replaceAll("'", "'\\''")}'`;
const err = openSync(join(run, 'server.log'), 'a');
const server = spawn('codex', ['app-server', '--listen', `unix://${socket}`,
  '-c', 'mcp_servers.lifetime_probe.command="python3"',
  '-c', `mcp_servers.lifetime_probe.args=${JSON.stringify(['-I', resolve('spikes/probe_mcp.py'), 'lifetime_probe', log])}`,
  '-c', 'mcp_servers.lifetime_probe.default_tools_approval_mode="approve"'], { cwd: root, stdio: ['ignore', err, err] });
let rpc, terminal;
try {
  for (let n = 0; n < 100 && !existsSync(socket); n++) await sleep(100);
  rpc = await RPC.websocket(socket);
  rpc.on('native', m => { if (m.method && m.id !== undefined) rpc.reject(m.id, 'lifetime probe grants no consent'); });
  note('initialize', { result: await rpc.call('initialize', { clientInfo: { name: 'agent-link-lifetime-probe', version: '0.1.0' }, capabilities: { experimentalApi: true } }) });
  rpc.notify('initialized');
  const pane = cli('terminals', 'create', '--local', '--workspace', workspace, '--cwd', root,
    '--command', `exec codex --remote ${quote(`unix://${socket}`)} ${quote('Lifecycle experiment. Do not use tools or write files. Reply with exactly: LIFETIME_READY')}`);
  terminal = pane.terminalId ?? pane.id ?? pane.terminal?.id;
  assert.ok(terminal, `no terminal id in ${JSON.stringify(pane)}`);
  note('pane', { terminal });
  let tid;
  for (let n = 0; n < 90; n++) {
    const list = await rpc.call('thread/loaded/list');
    for (const id of list.data ?? []) {
      const { thread } = await rpc.call('thread/read', { threadId: id, includeTurns: false });
      if (!thread.ephemeral && thread.threadSource !== 'thread_title') { tid = id; break; }
    }
    if (tid && existsSync(log)) break;
    await sleep(1000);
  }
  assert.ok(tid, 'no real TUI thread loaded');
  const screen = cli('terminals', 'read', '--local', '--workspace', workspace, '--terminal', terminal, '--max-lines', '60');
  writeFileSync(join(run, 'screen.json'), JSON.stringify(screen, null, 2));
  note('subscribe', { tid, result: await rpc.call('thread/resume', { threadId: tid, excludeTurns: true }) });
  const pids = readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse).filter(r => r.event === 'started').map(r => r.pid);
  assert.ok(pids.length > 0, 'no real MCP processes started');
  const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  note('before-close', { tid, pids, alive: pids.map(alive) });
  cli('terminals', 'close', '--local', '--workspace', workspace, '--terminal', terminal); terminal = undefined;
  for (const seconds of [0, 3, 65]) {
    if (seconds) await sleep(seconds * 1000);
    const list = await rpc.call('thread/loaded/list');
    note('after-close', { elapsedSeconds: seconds === 65 ? 68 : seconds, tid,
      loaded: (list.data ?? []).includes(tid), pids, alive: pids.map(alive) });
  }
  note('completed', { evidence: run, note: 'Experiment completed; it does not assert the design lifetime assumption is true.' });
} finally {
  if (terminal) { try { cli('terminals', 'close', '--local', '--workspace', workspace, '--terminal', terminal); } catch {} }
  rpc?.close(); server.kill('SIGTERM'); closeSync(err);
  await sleep(1000);
  if (server.exitCode === null && server.signalCode === null) server.kill('SIGKILL');
}
