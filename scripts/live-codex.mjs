// Real visible Codex TUIs + official MCP + production daemon/proxy/mailbox.
// Not ex1: the four-harness route matrix has its own live acceptance owner.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, openSync, closeSync, existsSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { call } from '../dist/ipc.js';
const root = process.cwd();
const state = resolve('.build/live', `cx-${Date.now()}`); mkdirSync(state, { recursive: true, mode: 0o700 });
const backend = join(state, 'up.sock'), tools = join(state, 'tools.sock'), proxy = join(state, 'codex.sock');
const tag = `CODEX_SLICE_${Date.now()}`;
writeFileSync(join(state, 'config.json'), JSON.stringify({ codex: { backend }, peers: false, grok: false }));
const env = { ...process.env, AGENT_LINK_STATE: state };
const fd = openSync(join(state, 'runtime.log'), 'a');
const server = spawn('codex', ['app-server', '--listen', `unix://${backend}`,
  '-c', `mcp_servers.agent-link.command=${JSON.stringify(process.execPath)}`,
  '-c', `mcp_servers.agent-link.args=${JSON.stringify([resolve('dist/mcp.js')])}`,
  '-c', `mcp_servers.agent-link.env.AGENT_LINK_STATE=${JSON.stringify(state)}`,
  '-c', 'mcp_servers.agent-link.default_tools_approval_mode="approve"'], { cwd: root, env, stdio: ['ignore', fd, fd] });
const daemon = spawn(process.execPath, ['dist/daemon.js'], { env, stdio: ['ignore', fd, fd] });
const cli = (...args) => JSON.parse(execFileSync('superset', [...args, '--json'], { encoding: 'utf8', timeout: 30_000 }));
const workspace = cli('workspaces', 'list', '--local').find(w => w.worktreePath === root)?.id;
assert.ok(workspace);
const quote = s => `'${s.replaceAll("'", "'\\''")}'`;
const panes = [];
let evidence = { tag, state, started: new Date().toISOString(), results: [] };
function record(name, result) { evidence.results.push({ name, result }); writeFileSync(join(state, 'evidence.json'), JSON.stringify(evidence, null, 2)); console.log(name, JSON.stringify(result)); }
async function until(fn, timeout = 120000) {
  const end = Date.now() + timeout; let last;
  while (Date.now() < end) { try { const value = await fn(); if (value) return value; } catch (e) { last = e; } await sleep(500); }
  throw new Error(`timed out: ${last ?? 'condition not reached'}`);
}
function pane(prompt) {
  const result = cli('terminals', 'create', '--local', '--workspace', workspace, '--cwd', root,
    '--command', `exec codex --remote ${quote(`unix://${proxy}`)} ${quote(prompt)}`);
  const id = result.terminalId ?? result.id; assert.ok(id); panes.push(id); return id;
}
try {
  await until(async () => existsSync(backend) && (await call(tools, { method: 'status' })).proxy, 20000);
  const first = pane('This is a test-owned peer messaging recipient. Do not write files or call shell tools. Reply READY, then handle future agent-link requests by answering exactly the requested tag.');
  const one = await until(async () => (await call(tools, { method: 'list' })).find(e => e.harness === 'codex'));
  record('first-joined', one);
  const second = pane(`Live agent-link transport test. Do not write files or call shell tools. Search tools for the agent-link MCP send tool if needed, then call it ONCE with to=${JSON.stringify(one.id)}, body=${JSON.stringify(`Reply with exactly ${tag}. Do not call any tools except agent-link reply if needed.`)}, kind="request". Finish your turn immediately after it returns; do not wait or poll. Subsequent messages are notifications unless marked request.`);
  const request = await until(async () => (await call(tools, { method: 'trace' })).find(m => m.to_id === one.id && m.body.includes(tag) && m.kind === 'request'), 180000);
  record('accepted-request', request);
  assert.notEqual(request.from_id, one.id);
  const answer = await until(async () => (await call(tools, { method: 'trace' })).find(m => m.in_reply_to === request.id && m.body.includes(tag) && m.state === 'delivered'), 240000);
  record('delivered-answer', answer);
  assert.equal(answer.from_id, request.to_id); assert.equal(answer.to_id, request.from_id);
  assert.equal((await call(tools, { method: 'trace', id: request.id })).message.request_state, 'answered');
  for (const [i, id] of panes.entries()) writeFileSync(join(state, `screen-${i}.json`), JSON.stringify(cli('terminals', 'read', '--local', '--workspace', workspace, '--terminal', id, '--max-lines', '120'), null, 2));
  cli('terminals', 'close', '--local', '--workspace', workspace, '--terminal', first); panes.splice(panes.indexOf(first), 1);
  await until(async () => !(await call(tools, { method: 'list' })).some(e => e.id === one.id), 10000);
  record('closed-tui-left', { endpoint: one.id });
  record('PASS', { contract: 'real Codex MCP -> exact peer TUI -> correlated answer -> sending TUI; visible disconnect removes membership' });
} catch (error) { record('FAIL', String(error)); throw error; }
finally {
  for (const id of panes) { try { cli('terminals', 'close', '--local', '--workspace', workspace, '--terminal', id); } catch {} }
  daemon.kill('SIGTERM'); server.kill('SIGTERM'); closeSync(fd);
  await sleep(1500);
  for (const child of [daemon, server]) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  console.log(`Evidence: ${state}`);
}
