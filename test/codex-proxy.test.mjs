// Boundary owner: actual Unix-WebSocket TUI/control proxy and native JSON protocol.
// Independent from router policy tests: catches attachment confusion, human-input contamination,
// swallowed native requests, and permission overrides.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import WebSocket, { WebSocketServer } from 'ws';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { Store } from '../dist/store.js';
import { Router } from '../dist/router.js';
import { Codex } from '../dist/codex.js';

async function until(predicate) { for (let n = 0; n < 100; n++) { const result = predicate(); if (result) return result; await sleep(10); } throw new Error('condition timed out'); }
test('native Codex proxy: exact visible binding, idle submission, human ownership and disconnect', async t => {
  await mkdir('.build/runtime', { recursive: true, mode: 0o700 });
  const dir = await mkdtemp(resolve('.build/runtime/px-'));
  const store = new Store(join(dir, 'mail.sqlite')); const router = new Router(store);
  const upstream = createServer(); const wss = new WebSocketServer({ server: upstream });
  let native, submitted, turn = 0, busy = false, nextThread = 'thread-one', version = '0.162.1'; const nativeCalls = [];
  const emit = (method, params, id) => native.send(JSON.stringify({ method, params, ...(id !== undefined ? { id } : {}) }));
  wss.on('connection', ws => {
    native = ws;
    ws.on('message', data => {
      const m = JSON.parse(data.toString()); nativeCalls.push(m);
      if (!m.method || m.id === undefined) return;
      let result = {};
      if (['thread/start', 'thread/resume'].includes(m.method)) result = { thread: { id: nextThread, cwd: dir, cliVersion: version, ephemeral: false } };
      if (m.method === 'thread/read') result = { thread: { id: 'thread-one', status: { type: busy ? 'active' : 'idle' } } };
      if (m.method === 'turn/start') { submitted = m; result = { turn: { id: `native-turn-${++turn}` } }; }
      ws.send(JSON.stringify({ id: m.id, result }));
    });
  });
  await new Promise(r => upstream.listen(join(dir, 'up.sock'), r));
  const proxy = new Codex(store, router, join(dir, 'proxy.sock'), join(dir, 'up.sock'));
  await proxy.start(); router.adapters.set('codex', proxy);
  const client = new WebSocket(`ws+unix://${join(dir, 'proxy.sock')}:/`);
  const received = []; client.on('message', data => received.push(JSON.parse(data.toString())));
  await new Promise((r, j) => { client.once('open', r); client.once('error', j); });
  t.after(async () => { client.terminate(); await proxy.close(); for (const c of wss.clients) c.terminate(); wss.close(); await new Promise(r => upstream.close(r)); store.close(); await rm(dir, { recursive: true }); });
  client.send(JSON.stringify({ id: 1, method: 'initialize', params: { clientInfo: { name: 'real-tui-contract' } } }));
  await until(() => received.find(m => m.id === 1));
  client.send(JSON.stringify({ id: 2, method: 'thread/start', params: {} }));
  const target = await until(() => store.endpoints().find(e => e.native === 'thread-one' && e.joined));
  if (process.platform === 'darwin') await until(() => store.endpoint(target.id).pid === process.pid);
  assert.equal(store.endpoint(target.id).activity, 'unknown', 'no native activity supplied yet');
  const sender = store.join({ native: 'other', name: 'other', harness: 'codex', cwd: dir, binding: 'other', seen: Date.now() });
  const request = router.send(sender.id, 'req', { to: target.id, kind: 'request', body: 'review' });
  busy = true; await router.tick(); assert.equal(store.message(request.id).state, 'queued'); assert.equal(submitted, undefined);
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM attempts').get().n, 0, 'busy liveness probes are not submission attempts');
  assert.equal(store.endpoint(target.id).activity, 'busy');
  busy = false; await router.tick(); assert.equal(store.message(request.id).state, 'delivered');
  assert.deepEqual(Object.keys(submitted.params).sort(), ['input', 'threadId']);
  assert.equal(submitted.params.threadId, 'thread-one');
  emit('item/commandExecution/requestApproval', { threadId: 'thread-one', turnId: 'native-turn-1' }, 'approval-1');
  await until(() => received.find(m => m.id === 'approval-1'));
  assert.equal(nativeCalls.some(m => m.id === 'approval-1'), false);
  client.send(JSON.stringify({ id: 'approval-1', result: { decision: 'decline' } }));
  await until(() => nativeCalls.find(m => m.id === 'approval-1'));
  client.send(JSON.stringify({ id: 3, method: 'turn/steer', params: { threadId: 'thread-one', expectedTurnId: 'native-turn-1', input: [{ type: 'text', text: 'human input' }] } }));
  await until(() => nativeCalls.find(m => m.id === 3));
  emit('item/completed', { threadId: 'thread-one', turnId: 'native-turn-1', item: { type: 'agentMessage', text: 'unrelated human output', phase: 'final_answer' } });
  emit('turn/completed', { threadId: 'thread-one', turn: { id: 'native-turn-1', status: 'completed' } });
  await sleep(20); proxy.flush();
  assert.equal(store.message(request.id).request_state, 'open'); assert.equal(store.messages().length, 1);
  nextThread = 'unsupported-thread'; version = '0.999.0';
  client.send(JSON.stringify({ id: 4, method: 'thread/resume', params: { threadId: nextThread } }));
  await until(() => received.find(m => m.id === 4));
  assert.equal(store.endpoint(target.id).joined, false, 'switching to an unsupported native thread must unbind the old visible target');
  assert.equal(store.endpoints().some(e => e.native === nextThread && e.joined), false);
  assert.ok(store.candidates().some(c => c.native === nextThread && c.code === 'UNTESTED_VERSION'));
  assert.ok(store.endpoint(target.id).left_at > 0);
  client.close(); await until(() => proxy.tunnels.size === 0);
  assert.deepEqual(store.candidates(), []);
  assert.equal(store.endpoint(sender.id).joined, true);
});
