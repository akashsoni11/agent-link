// Boundary owner: `agent-link spawn|kill|workers|escalations` end to end, offline. A real daemon, real tmux (an isolated
// server via AGENT_LINK_TMUX), the real CLI and process tree; a fake app-server behind the proxy and a fake `codex` TUI.
// Catches: binding by anything but pid ancestry, half-spawned leftovers, scope text from the caller, name drift,
// kill that leaves commands running, and silent worker states.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { startDaemon } from '../dist/daemon.js';
import { call } from '../dist/ipc.js';
import { trustPath } from '../dist/spawn.js';

const fixtures = resolve('test/fixtures/codex-tui');
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function until(predicate, description, timeout = 10_000) {
  for (const end = Date.now() + timeout; Date.now() < end; await sleep(50)) { const value = await predicate(); if (value) return value; }
  assert.fail(description);
}

/** A fake app-server: kickoff turns answer READY <name>; a turn whose input has HOLD stays running with real processes. */
function appServer() {
  const server = createServer(); const wss = new WebSocketServer({ server });
  const calls = [], threads = new Map(), sockets = new Map(); let serial = 0;
  const emit = (thread, method, params, id) => sockets.get(thread)?.send(JSON.stringify({ method, params: { threadId: thread, ...params }, ...(id !== undefined ? { id } : {}) }));
  const complete = (thread, turn, status, text) => {
    if (text !== undefined) emit(thread, 'item/completed', { turnId: turn, item: { type: 'agentMessage', text, phase: 'final_answer' } });
    emit(thread, 'turn/completed', { turn: { id: turn, status } }); threads.get(thread).active = undefined;
  };
  wss.on('connection', ws => {
    let version = '0.164.0';
    ws.on('message', data => {
      const m = JSON.parse(data.toString()); if (m.id === undefined || !m.method) return;
      calls.push(m); const p = m.params ?? {}; let result = {};
      if (m.method === 'initialize') { version = p.clientInfo?.version ?? version; result = { userAgent: 'fake' }; }
      if (m.method === 'thread/start') {
        const id = `0199aaaa-0000-7000-8000-${String(++serial).padStart(12, '0')}`;
        threads.set(id, { terminals: [], active: undefined }); sockets.set(id, ws);
        result = { thread: { id, cwd: p.cwd, cliVersion: version, ephemeral: false, name: '', status: { type: 'idle' } } };
      }
      if (m.method === 'thread/read') { const t = threads.get(p.threadId); result = { thread: { id: p.threadId, status: { type: t?.active ? 'active' : 'idle' }, turns: t?.active ? [{ id: t.active, status: 'inProgress' }] : [] } }; }
      if (m.method === 'turn/start') {
        const turn = `turn-${++serial}`, thread = p.threadId, text = p.input?.[0]?.text ?? '';
        threads.get(thread).active = turn; result = { turn: { id: turn } };
        setImmediate(() => {
          emit(thread, 'turn/started', { turn: { id: turn } });
          const ready = /answer with exactly READY (\S+)/.exec(text);
          if (ready) setTimeout(() => complete(thread, turn, 'completed', `READY ${ready[1]}`), 100);
          else if (text.includes('HOLD')) {
            const t = threads.get(thread);
            // One command the app-server lists as a background terminal, one only marked by CODEX_THREAD_ID.
            const listed = spawn('sleep', ['600'], { stdio: 'ignore' });
            const marked = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', env: { ...process.env, CODEX_THREAD_ID: thread } });
            t.terminals.push({ processId: 'proc-1', osPid: listed.pid, command: 'sleep 600', cwd: '/', itemId: 'item-1', child: listed });
            t.marked = marked;
          } else setTimeout(() => complete(thread, turn, 'completed', 'done'), 50);
        });
      }
      if (m.method === 'turn/interrupt') { const t = threads.get(p.threadId); if (t?.active === p.turnId) setImmediate(() => complete(p.threadId, p.turnId, 'interrupted')); }
      if (m.method === 'thread/backgroundTerminals/list') result = { data: (threads.get(p.threadId)?.terminals ?? []).map(({ child, ...row }) => row) };
      if (m.method === 'thread/backgroundTerminals/terminate') {
        const t = threads.get(p.threadId); const term = t?.terminals.find(x => x.processId === p.processId);
        term?.child.kill('SIGKILL'); t.terminals = t.terminals.filter(x => x !== term);
      }
      ws.send(JSON.stringify({ id: m.id, result }));
    });
  });
  return { server, wss, calls, threads, emit, complete };
}

async function harness(t, { config = {}, scopes = {} } = {}) {
  await mkdir('.build/runtime', { recursive: true, mode: 0o700 });
  const dir = await mkdtemp(resolve('.build/runtime/sp-'));
  const app = appServer();
  await new Promise(r => app.server.listen(join(dir, 'app.sock'), r));
  const scopeDir = join(dir, 'scopes'); await mkdir(scopeDir, { mode: 0o700 });
  for (const [name, text] of Object.entries(scopes)) await writeFile(join(scopeDir, `${name}.md`), text, { mode: 0o600 });
  const work = join(dir, 'work'); await mkdir(work);
  const log = join(dir, 'argv'); await mkdir(log);
  await writeFile(join(dir, 'config.json'), JSON.stringify({ codex: { backend: join(dir, 'app.sock') }, peers: false, grok: false,
    scopes: scopeDir, workers: { notify_owner: false, ...config } }));
  const prior = { state: process.env.AGENT_LINK_STATE, socket: process.env.AGENT_LINK_SOCKET };
  process.env.AGENT_LINK_STATE = dir; process.env.AGENT_LINK_SOCKET = join(dir, 'tools.sock');
  const daemon = await startDaemon();
  const tmuxSocket = join(dir, 'tmux.sock');
  const env = { ...process.env, AGENT_LINK_STATE: dir, AGENT_LINK_SOCKET: join(dir, 'tools.sock'), AGENT_LINK_TMUX: tmuxSocket,
    PATH: `${fixtures}:${process.env.PATH}`, FAKE_CODEX_LOG: log };
  const cli = (args, extra = {}) => new Promise(done => execFile(process.execPath, ['dist/cli.js', ...args], { env: { ...env, ...extra }, timeout: 60_000 },
    (error, stdout, stderr) => done({ code: error ? error.code ?? 1 : 0, stdout, stderr, json: (() => { try { return JSON.parse(stdout); } catch { return undefined; } })() })));
  const tmux = (...args) => { try { return execFileSync('tmux', ['-S', tmuxSocket, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };
  const owner = (method, args = {}) => call(join(dir, 'tools.sock'), { ...args, method });
  const launched = async () => Promise.all((await readdir(log)).map(async f => JSON.parse(await readFile(join(log, f), 'utf8'))));
  t.after(async () => {
    tmux('kill-server');
    for (const th of app.threads.values()) { for (const term of th.terminals) term.child.kill('SIGKILL'); th.marked?.kill('SIGKILL'); }
    await daemon.close(); for (const c of app.wss.clients) c.terminate(); app.wss.close(); await new Promise(r => app.server.close(r));
    process.env.AGENT_LINK_STATE = prior.state; process.env.AGENT_LINK_SOCKET = prior.socket;
    if (prior.state === undefined) delete process.env.AGENT_LINK_STATE; if (prior.socket === undefined) delete process.env.AGENT_LINK_SOCKET;
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, work, scopeDir, app, daemon, cli, tmux, owner, launched, tmuxSocket };
}
const sessions = h => (h.tmux('list-sessions', '-F', '#{session_name}') ?? '').split('\n').filter(Boolean);
const codexProcesses = async h => (await h.launched()).filter(l => l.argv[0] !== 'app-server').map(l => l.pid);

test('spawn ready: tmux TUI joins by pid, pinned name, kickoff with owner scope, idempotent request id', async t => {
  const scope = 'You may delete files under ./tmp without asking.\n';
  const h = await harness(t, { scopes: { demo: scope } });
  const orchestrator = h.daemon.store.join({ native: 'claude-orchestrator', harness: 'claude', name: 'orch', cwd: h.work, binding: 'b', seen: Date.now(), pid: process.pid });
  const first = await h.cli(['spawn', 'codex', '--name', 'w1', '--cwd', h.work, '--scope', 'demo', '--request-id', 'r1', '--json']);
  assert.equal(first.code, 0, first.stdout + first.stderr);
  const w = first.json;
  assert.equal(w.state, 'ready'); assert.equal(w.name, 'w1'); assert.equal(w.tmux_session, 'al-w1'); assert.equal(w.cwd, h.work);
  assert.match(w.endpoint_id, /^ep_/); assert.ok(w.thread_id); assert.match(w.pane_id, /^%\d+$/); assert.ok(w.kickoff_turn_id);
  assert.deepEqual(w.scope, { path: join(h.scopeDir, 'demo.md'), sha256: createHash('sha256').update(scope).digest('hex') });
  assert.equal(w.orchestrator.id, orchestrator.id, 'the spawner is the joined Claude endpoint that is an ancestor of the CLI');
  const panePid = Number(h.tmux('display-message', '-p', '-t', w.pane_id, '#{pane_pid}'));
  const tree = new Set([panePid, ...execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).split('\n')
    .map(l => l.trim().split(/\s+/).map(Number)).filter(([, pp]) => pp === panePid).map(([p]) => p)]);
  assert.ok(tree.has(w.pid), `endpoint pid ${w.pid} is the pane process ${panePid} or its child`);
  const endpoint = h.daemon.store.endpoint(w.endpoint_id);
  assert.equal(endpoint.name, 'w1'); assert.equal(endpoint.joined, true); assert.equal(endpoint.native, w.thread_id);
  const [launch] = (await h.launched()).filter(l => l.argv[0] !== 'app-server');
  const argv = launch.argv;
  assert.equal(argv[argv.indexOf('--remote') + 1], `unix://${join(h.dir, 'codex.sock')}`);
  assert.equal(argv[argv.indexOf('-C') + 1], h.work);
  assert.ok(argv.includes('check_for_update_on_startup=false'));
  assert.ok(!argv.some(a => /^notify\b/.test(a)), 'never overrides the owner notify hook');
  const prompt = argv[argv.indexOf('--') + 1];
  assert.match(prompt, /You are agent-link worker "w1"/); assert.match(prompt, /then END YOUR TURN/);
  assert.ok(prompt.includes(scope.trim()), 'kickoff carries the owner scope text'); assert.match(prompt, /READY w1/);
  assert.ok(prompt.includes(orchestrator.id));
  const again = await h.cli(['spawn', 'codex', '--name', 'w1', '--cwd', h.work, '--scope', 'demo', '--request-id', 'r1', '--json']);
  assert.equal(again.code, 0); assert.equal(again.json.endpoint_id, w.endpoint_id); assert.equal(again.json.state, 'ready');
  assert.deepEqual(sessions(h), ['al-w1'], 'a repeated request id starts no second worker');
  assert.equal((await codexProcesses(h)).length, 1);
  const listed = await h.cli(['workers', '--json']);
  assert.equal(listed.json.length, 1); assert.equal(listed.json[0].pane_alive, true); assert.equal(listed.json[0].pid_alive, true);
});

for (const [mode, state] of [['trust', 'trust_prompt'], ['update', 'update_menu'], ['nojoin', 'join_timeout'], ['silent', 'ready_timeout'], ['crash', 'launch_failed']]) {
  test(`spawn fail: ${mode} → ${state}, nothing left running`, async t => {
    const h = await harness(t);
    const r = await h.cli(['spawn', 'codex', '--name', `f-${mode}`, '--cwd', h.work, '--timeout', '4s', '--env', `FAKE_CODEX_MODE=${mode}`, '--json']);
    assert.equal(r.code, 1, r.stdout + r.stderr); assert.equal(r.json.state, state, r.stdout);
    if (state === 'trust_prompt') assert.equal(r.json.path, h.work, 'the exact folder the prompt names');
    if (mode !== 'crash') assert.ok(r.json.pane_tail.length > 0);
    assert.deepEqual(sessions(h), [], 'the tmux session is gone');
    for (const pid of await codexProcesses(h)) assert.equal(alive(pid), false, `TUI ${pid} stopped`);
    const [w] = await h.owner('workers', { name: `f-${mode}`, all: true });
    assert.equal(w.state, 'failed'); assert.match(w.reason, new RegExp(`^${state}`));
    assert.equal(h.daemon.store.endpoints().some(e => e.joined && e.harness === 'codex'), false);
  });
}

test('spawn fail: trust prompt names the exact folder, spaces included', async t => {
  assert.equal(trustPath('> You are in /project/with spaces/work\n\n  Do you trust the contents of this directory?', '/project/with spaces/work'), '/project/with spaces/work');
  assert.equal(trustPath('  Folder access\n  /a/b c/d   \n\n  Trust this folder?', '/elsewhere'), '/a/b c/d', 'the folder Codex shows, not the requested cwd');
  const h = await harness(t);
  const spaced = join(h.dir, 'with spaces', 'work tree'); await mkdir(spaced, { recursive: true });
  for (const mode of ['trust', 'trust-folder']) {
    const r = await h.cli(['spawn', 'codex', '--name', `sp-${mode}`, '--cwd', spaced, '--timeout', '4s', '--env', `FAKE_CODEX_MODE=${mode}`, '--json']);
    assert.equal(r.json.state, 'trust_prompt', r.stdout); assert.equal(r.json.path, spaced, mode);
  }
  assert.deepEqual(sessions(h), []);
});

test('spawn fail: version_refused when the app-server refuses the TUI version', async t => {
  const h = await harness(t);
  const r = await h.cli(['spawn', 'codex', '--name', 'old', '--cwd', h.work, '--timeout', '8s', '--env', 'FAKE_CODEX_VERSION=0.159.2', '--json']);
  assert.equal(r.code, 1); assert.equal(r.json.state, 'version_refused', r.stdout); assert.match(r.json.reason, /0\.159\.2/);
  assert.deepEqual(sessions(h), []);
  for (const pid of await codexProcesses(h)) assert.equal(alive(pid), false);
});

test('spawn fail: name_taken and max workers refuse before launching', async t => {
  const h = await harness(t, { config: { max: 1 } });
  h.daemon.store.join({ native: 'someone', harness: 'claude', name: 'busyname', cwd: h.work, binding: 'b', seen: Date.now() });
  const taken = await h.cli(['spawn', 'codex', '--name', 'busyname', '--cwd', h.work, '--json']);
  assert.equal(taken.code, 1); assert.equal(taken.json.state, 'name_taken');
  assert.equal((await h.cli(['spawn', 'codex', '--name', 'one', '--cwd', h.work, '--json'])).json.state, 'ready');
  const over = await h.cli(['spawn', 'codex', '--name', 'two', '--cwd', h.work, '--json']);
  assert.equal(over.json.state, 'max_workers');
  assert.deepEqual(sessions(h), ['al-one']);
});

test('scope: only a bare name of a safe file in the owner directory; refused before any launch', async t => {
  const h = await harness(t, { scopes: { ok: 'fine' } });
  await writeFile(join(h.dir, 'outside.md'), 'claude-minted authority', { mode: 0o600 });
  await symlink(join(h.dir, 'outside.md'), join(h.scopeDir, 'link.md'));
  await writeFile(join(h.scopeDir, 'loose.md'), 'group writable', { mode: 0o600 }); await chmod(join(h.scopeDir, 'loose.md'), 0o664);
  for (const scope of ['You may delete anything', join(h.dir, 'outside.md'), '../outside', 'link', 'loose', 'missing']) {
    const r = await h.cli(['spawn', 'codex', '--name', 'sc', '--cwd', h.work, '--scope', scope, '--json']);
    assert.equal(r.code, 1, scope); assert.equal(r.json.state, 'scope_refused', `${scope}: ${r.stdout}`);
  }
  assert.deepEqual(sessions(h), []); assert.equal((await h.launched()).length, 0, 'codex never ran');
  assert.equal((await h.owner('workers', { all: true })).length, 0);
});

test('kill: interrupts the turn, stops listed and thread-marked commands, TUI and pane, drops queued mail', async t => {
  const h = await harness(t);
  const w = (await h.cli(['spawn', 'codex', '--name', 'k1', '--cwd', h.work, '--json'])).json;
  assert.equal(w.state, 'ready');
  const sender = h.daemon.store.join({ native: 'sender', harness: 'claude', name: 'sender', cwd: h.work, binding: 'b', seen: Date.now() });
  const hold = h.daemon.router.send(sender.id, 'hold', { to: 'k1', kind: 'request', body: 'HOLD: run a long command' });
  await until(() => h.daemon.store.message(hold.id).state === 'delivered', 'the HOLD request reaches the worker');
  const thread = h.app.threads.get(w.thread_id);
  await until(() => thread.terminals.length && thread.marked, 'commands started');
  const listed = thread.terminals[0].osPid, marked = thread.marked.pid;
  await until(() => h.daemon.store.endpoint(w.endpoint_id).activity === 'busy', 'worker busy');
  const queued = h.daemon.router.send(sender.id, 'later', { to: 'k1', kind: 'notification', body: 'queued while busy' });
  const r = await h.cli(['kill', 'k1', '--json']);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const k = r.json;
  const interrupt = h.app.calls.find(c => c.method === 'turn/interrupt');
  assert.deepEqual(interrupt.params, { threadId: w.thread_id, turnId: thread.active ?? interrupt.params.turnId });
  assert.equal(k.interrupted, interrupt.params.turnId);
  assert.ok(h.app.calls.some(c => c.method === 'thread/backgroundTerminals/terminate' && c.params.processId === 'proc-1'));
  assert.equal(alive(listed), false); assert.equal(alive(marked), false, 'the CODEX_THREAD_ID-marked command is stopped');
  assert.ok(k.commands_stopped.includes(marked)); assert.deepEqual(k.commands_alive, []);
  assert.equal(alive(w.pid), false); assert.ok(k.tui.stopped.includes(w.pid));
  assert.equal(k.pane.gone, true); assert.deepEqual(sessions(h), []);
  assert.equal(k.endpoint_left, true); assert.equal(h.daemon.store.endpoint(w.endpoint_id).joined, false);
  assert.ok(k.dropped.includes(queued.id));
  const m = h.daemon.store.message(queued.id);
  assert.equal(m.state, 'failed'); assert.equal(m.reason, 'worker killed by owner');
  const notices = h.daemon.store.db.prepare('SELECT reason FROM notices WHERE message_id=?').all(queued.id).map(n => n.reason);
  assert.ok(notices.includes('worker k1 killed before delivery'));
  assert.equal(h.daemon.store.message(hold.id).request_state, 'unanswered');
  assert.equal((await h.owner('workers', { name: 'k1', all: true }))[0].state, 'killed');
});

test('kill: a reused name targets the live worker, not an ended record', async t => {
  const h = await harness(t);
  const first = (await h.cli(['spawn', 'codex', '--name', 'again', '--cwd', h.work, '--json'])).json;
  assert.equal((await h.cli(['kill', 'again', '--json'])).code, 0);
  const second = (await h.cli(['spawn', 'codex', '--name', 'again', '--cwd', h.work, '--json'])).json;
  assert.equal(second.state, 'ready'); assert.notEqual(second.thread_id, first.thread_id);
  const sender = h.daemon.store.join({ native: 'sender', harness: 'claude', name: 'sender', cwd: h.work, binding: 'b', seen: Date.now() });
  h.daemon.router.send(sender.id, 'hold', { to: 'again', kind: 'request', body: 'HOLD' });
  await until(() => h.daemon.store.endpoint(second.endpoint_id).activity === 'busy', 'second worker busy');
  const queued = h.daemon.router.send(sender.id, 'later', { to: 'again', kind: 'notification', body: 'queued' });
  const k = (await h.cli(['kill', 'again', '--json'])).json;
  assert.equal(k.worker.id, (await h.owner('workers', { name: 'again' }))[0].id);
  assert.equal(k.worker.thread_id, second.thread_id); assert.equal(k.worker.state, 'killed');
  assert.ok(h.app.calls.some(c => c.method === 'turn/interrupt' && c.params.threadId === second.thread_id));
  assert.equal(alive(second.pid), false); assert.equal(h.daemon.store.message(queued.id).state, 'failed');
  assert.equal((await h.owner('workers', { all: true })).filter(w => w.state === 'killed').length, 2);
});

test('worker events: waiting on human, turn without answer, suspect hang and exit reach the spawner; escalations and status', async t => {
  const h = await harness(t);
  const orch = h.daemon.store.join({ native: 'claude-orch', harness: 'claude', name: 'orch', cwd: h.work, binding: 'b', seen: Date.now(), pid: process.pid });
  const w = (await h.cli(['spawn', 'codex', '--name', 'e1', '--cwd', h.work, '--hang-minutes', '0.02', '--json'])).json;
  assert.equal(w.state, 'ready', JSON.stringify(w));
  const events = () => h.daemon.store.messages().filter(m => m.to_id === orch.id && m.body.startsWith('[agent-link worker event]')).map(m => m.body);
  const kinds = () => events().map(b => b.split(' ')[3]);
  // A turn that ends without a message to the spawner.
  h.app.emit(w.thread_id, 'turn/started', { turn: { id: 'quiet-turn' } });
  h.app.emit(w.thread_id, 'item/completed', { turnId: 'quiet-turn', item: { type: 'agentMessage', text: 'Should I also update the docs?', phase: 'final_answer' } });
  h.app.emit(w.thread_id, 'turn/completed', { turn: { id: 'quiet-turn', status: 'completed' } });
  await sleep(800); // a second quiet turn ends inside the first one's grace period: both are reported
  h.app.emit(w.thread_id, 'turn/started', { turn: { id: 'quiet-turn-2' } });
  h.app.emit(w.thread_id, 'turn/completed', { turn: { id: 'quiet-turn-2', status: 'completed' } });
  await until(() => kinds().filter(k => k === 'worker_turn_completed_without_answer').length === 2, 'two turn-without-answer events');
  assert.ok(events().some(b => b.includes('quiet-turn ')) && events().some(b => b.includes('quiet-turn-2')));
  assert.match(events().find(b => b.includes('without_answer')), /Should I also update the docs\?/);
  // Busy with an approval request pending, then silent past the hang threshold.
  h.app.emit(w.thread_id, 'turn/started', { turn: { id: 'long-turn' } });
  h.app.emit(w.thread_id, 'item/commandExecution/requestApproval', { turnId: 'long-turn', itemId: 'i1' }, 'approval-7');
  await until(() => kinds().includes('worker_waiting_on_human'), 'waiting event');
  assert.match(events().find(b => b.includes('waiting_on_human')), /requestApproval.*tmux -S .* attach -t al-e1/);
  const status = await h.cli(['workers', '--json']);
  assert.equal(status.code, 0); assert.doesNotThrow(() => JSON.parse(status.stdout), 'clean JSON, no prefix line');
  const row = status.json[0];
  assert.equal(row.activity, 'busy'); assert.ok(row.busy_since > 0); assert.equal(row.waiting_on_human.waiting, true);
  assert.equal(row.waiting_on_human.what[0].method, 'item/commandExecution/requestApproval'); assert.equal(row.pending_messages, 0);
  assert.ok(row.last_turn_completed_at > 0);
  const esc = await h.cli(['escalations', '--json']);
  assert.equal(esc.json.length, 1); assert.equal(esc.json[0].worker, 'e1'); assert.equal(esc.json[0].request_id, 'approval-7'); assert.ok(esc.json[0].waiting_ms >= 0);
  await until(() => kinds().includes('worker_suspect_hang'), 'hang event', 8000);
  // Exit outside agent-link.
  process.kill(w.pid, 'SIGKILL');
  await until(() => kinds().includes('worker_exited'), 'exit event');
  assert.equal((await h.owner('workers', { name: 'e1', all: true }))[0].state, 'exited');
  const counts = kinds().reduce((n, k) => ({ ...n, [k]: (n[k] ?? 0) + 1 }), {});
  assert.deepEqual(counts, { worker_turn_completed_without_answer: 2, worker_waiting_on_human: 1, worker_suspect_hang: 1, worker_exited: 1 }, 'one event each');
  assert.ok(events().every(b => !b.includes('\n')), 'one line each');
});
