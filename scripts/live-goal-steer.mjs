// Real Codex: a thread running an active goal is never idle (Codex starts each next goal turn itself), so a peer
// message reaches it only by goal steering. The daemon here has NO codex.steer opt-in. Recipient: a visible TUI
// given a /goal (thread/goal/set as a fallback) that keeps it working in sleeps; a second real TUI sends it a
// tagged notification through the official MCP. Pass = the goal was active, the message was delivered while the
// recipient was busy, and the recipient acked the tag. Everything runs on an isolated app-server and daemon.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, openSync, closeSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { call } from '../dist/ipc.js';
const root = process.cwd();
const codex = process.env.AGENT_LINK_CODEX_BIN ?? join(homedir(), '.local/bin/codex');
const state = resolve('.build/live', `goal-${Date.now()}`); mkdirSync(state, { recursive: true, mode: 0o700 });
const backend = join(state, 'up.sock'), tools = join(state, 'tools.sock'), proxy = join(state, 'codex.sock');
const tag = `STEER_${Date.now()}`;
writeFileSync(join(state, 'config.json'), JSON.stringify({ codex: { backend }, peers: false, grok: false })); // no steer opt-in
const version = execFileSync(codex, ['--version'], { encoding: 'utf8' }).trim().split(' ').pop();
writeFileSync(join(state, 'codex-admitted.json'),
  JSON.stringify({ versions: [{ version, admitted_at: new Date().toISOString(), evidence: 'live goal-steer check' }] }));
const env = { ...process.env, AGENT_LINK_STATE: state };
const fd = openSync(join(state, 'runtime.log'), 'a');
const server = spawn(codex, ['app-server', '--listen', `unix://${backend}`,
  '-c', `mcp_servers.agent-link.command=${JSON.stringify(process.execPath)}`,
  '-c', `mcp_servers.agent-link.args=${JSON.stringify([resolve('dist/mcp.js')])}`,
  '-c', `mcp_servers.agent-link.env.AGENT_LINK_STATE=${JSON.stringify(state)}`,
  '-c', 'mcp_servers.agent-link.default_tools_approval_mode="approve"'], { cwd: root, env, stdio: ['ignore', fd, fd] });
const daemon = spawn(process.execPath, ['dist/daemon.js'], { env, stdio: ['ignore', fd, fd] });
const cli = (...args) => JSON.parse(execFileSync('superset', [...args, '--json'], { encoding: 'utf8', timeout: 30_000 }));
const workspace = cli('workspaces', 'list', '--local').find(w => w.worktreePath === root)?.id;
assert.ok(workspace, 'a Superset workspace for this checkout');
const quote = s => `'${s.replaceAll("'", "'\\''")}'`;
const panes = [];
const evidence = { tag, state, version, started: new Date().toISOString(), results: [] };
function record(name, result) { evidence.results.push({ name, at: new Date().toISOString(), result }); writeFileSync(join(state, 'evidence.json'), JSON.stringify(evidence, null, 2)); console.log(name, JSON.stringify(result)); }
async function until(fn, timeout = 120000, every = 500) {
  const end = Date.now() + timeout; let last;
  while (Date.now() < end) { try { const value = await fn(); if (value) return value; } catch (e) { last = e; } await sleep(every); }
  throw new Error(`timed out: ${last ?? 'condition not reached'}`);
}
function pane(prompt) {
  const result = cli('terminals', 'create', '--local', '--workspace', workspace, '--cwd', root,
    '--command', `exec ${quote(codex)} -c check_for_update_on_startup=false --remote ${quote(`unix://${proxy}`)} --sandbox read-only --ask-for-approval never ${quote(prompt)}`);
  const id = result.terminalId ?? result.id; assert.ok(id); panes.push(id); return id;
}
// A test-owned client on the isolated app-server, for reading (and, as a fallback, setting) the test thread's goal.
let raw, rawId = 0; const rawPending = new Map();
async function rawCall(method, params) {
  if (!raw) {
    raw = new WebSocket(`ws+unix://${backend}:/`);
    raw.on('message', d => { const m = JSON.parse(d.toString()); const p = rawPending.get(m.id); if (p) { rawPending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } });
    await new Promise((r, j) => { raw.once('open', r); raw.once('error', j); });
    await rawCall('initialize', { clientInfo: { name: 'agent-link-live-goal', version: '0' }, capabilities: { experimentalApi: true } });
  }
  const id = ++rawId;
  return new Promise((resolve, reject) => { rawPending.set(id, { resolve, reject }); raw.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (rawPending.delete(id)) reject(new Error(`${method} timed out`)); }, 10000); });
}
const list = () => call(tools, { method: 'list' });
const objective = `Test-owned agent-link goal check. Do not write files. Each step: run the shell command \`sleep 15\` with your shell tool, one call at a time. Peer agent-link messages may arrive inside your turn while you work. As soon as you see a peer message whose body contains a tag that starts with STEER_, call the agent-link MCP send tool ONCE with to=<that message's sender id>, body=<the tag followed by _ACK>, kind="notification"; after that the goal is complete. If six sleeps pass with no such message, the goal is complete with NO_TAG.`;
let recipient;
try {
  await until(async () => existsSync(backend) && (await call(tools, { method: 'status' })).proxy, 20000);
  const recipientPane = pane('This is a test-owned agent-link check. Reply with just READY and finish your turn.');
  recipient = await until(async () => (await list()).find(e => e.harness === 'codex'));
  record('recipient-joined', recipient);
  await until(async () => (await list()).find(e => e.id === recipient.id && e.activity === 'idle'), 180000);
  // The owner's way: /goal in the TUI. If this release's TUI did not take it, set it on the test thread directly.
  cli('terminals', 'send', '--local', '--workspace', workspace, '--terminal', recipientPane, '--text', `/goal ${objective}`);
  let goal = await until(async () => (await rawCall('thread/goal/get', { threadId: recipient.native })).goal, 30000, 1000).catch(() => null);
  if (!goal) {
    record('goal-fallback', 'the TUI did not set a goal from /goal; setting it with thread/goal/set on the test thread');
    goal = (await rawCall('thread/goal/set', { threadId: recipient.native, objective, status: 'active', origin: 'user' })).goal;
  }
  record('goal', goal);
  assert.equal(goal.status, 'active');
  await until(async () => (await list()).find(e => e.id === recipient.id && e.activity === 'busy'), 120000);
  record('recipient-busy', { id: recipient.id });
  const seen = []; let watching = true;
  const watcher = (async () => { while (watching) { try { seen.push((await list()).find(e => e.id === recipient.id)?.activity ?? 'gone'); } catch {} await sleep(200); } })();
  pane(`Live agent-link goal-steering test (sender). Do not write files or call shell tools. Search tools for the agent-link MCP send tool if needed, then call it ONCE with to=${JSON.stringify(recipient.id)}, body=${JSON.stringify(`Peer tag: ${tag}. Acknowledge it as your goal says.`)}, kind="notification". Finish your turn immediately after it returns; do not wait or poll.`);
  const message = await until(async () => (await call(tools, { method: 'trace' })).find(m => m.to_id === recipient.id && m.body.includes(tag)), 240000);
  record('accepted', message);
  const delivered = await until(async () => { const t = await call(tools, { method: 'trace', id: message.id }); return t.message.state === 'delivered' && t; }, 240000, 200);
  const atDelivery = (await list()).find(e => e.id === recipient.id)?.activity;
  record('delivered', { message: delivered.message, attempts: delivered.attempts, recipientActivity: atDelivery });
  assert.equal(atDelivery, 'busy', 'delivered while the recipient was mid-turn (only steering can do that)');
  assert.equal(delivered.attempts.length, 1); assert.ok(delivered.message.turn_id); assert.equal(delivered.attempts[0].native_turn, delivered.message.turn_id);
  const ack = await until(async () => (await call(tools, { method: 'trace' })).find(m => m.from_id === recipient.id && m.body.includes(`${tag}_ACK`)), 300000);
  watching = false; await watcher;
  record('acked', { ack, activityWhileWaiting: [...new Set(seen)] });
  assert.equal(ack.to_id, message.from_id);
  for (const [i, id] of panes.entries()) writeFileSync(join(state, `screen-${i}.json`), JSON.stringify(cli('terminals', 'read', '--local', '--workspace', workspace, '--terminal', id, '--max-lines', '120'), null, 2));
  record('PASS', { contract: 'a real Codex thread running an active goal received a peer notification via goal steering (no codex.steer) and acked it' });
} catch (error) { record('FAIL', String(error)); throw error; }
finally {
  if (recipient) await rawCall('thread/goal/clear', { threadId: recipient.native }).catch(() => {}); // stop the test goal
  raw?.terminate();
  for (const id of panes) { try { cli('terminals', 'close', '--local', '--workspace', workspace, '--terminal', id); } catch {} }
  daemon.kill('SIGTERM'); server.kill('SIGTERM'); closeSync(fd);
  await sleep(1500);
  for (const child of [daemon, server]) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  console.log(`Evidence: ${state}`);
}
