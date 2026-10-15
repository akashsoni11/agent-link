// Owner API boundary: real private Unix socket + durable mailbox, not a mocked handler.
// Guards version discovery, cursor loss/restart, JSON streaming/backpressure, and audited
// explicit resolution. Existing router/CLI tests do not exercise these wire contracts.
// Native refusal diagnostics are exercised through real registry/socket/process facts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile, rm, chmod } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { connect, createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { DatabaseSync } from 'node:sqlite';
import { startDaemon } from '../dist/daemon.js';
import { call } from '../dist/ipc.js';
import { Store } from '../dist/store.js';
import { Peers, processStart } from '../dist/peers.js';

async function until(check, message = 'condition', ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const result = check(); if (result) return result; await sleep(20); }
  throw new Error(`timed out: ${message}`);
}
async function setup(t) {
  await mkdir('.build/runtime', { recursive: true, mode: 0o700 });
  const dir = await mkdtemp(resolve('.build/runtime/oa-'));
  await writeFile(join(dir, 'config.json'), JSON.stringify({ codex: false, peers: false, grok: false }));
  const old = process.env.AGENT_LINK_STATE; process.env.AGENT_LINK_STATE = dir;
  let daemon = await startDaemon();
  const socket = join(dir, 'tools.sock');
  t.after(async () => { await daemon.close(); if (old === undefined) delete process.env.AGENT_LINK_STATE; else process.env.AGENT_LINK_STATE = old; await rm(dir, { recursive: true }); });
  const api = (method, args = {}) => call(socket, { method, ...args });
  await api('pause');
  const peer = native => daemon.store.join({ native, harness: 'service', name: native, cwd: dir, binding: native, seen: Date.now(), activity: 'idle', pid: process.pid });
  const a = peer('sender'), b = peer('recipient');
  const send = (key = 'one', kind = 'notification') => daemon.router.send(a.id, key, { to: b.id, kind, body: 'owner API payload' });
  return { dir, socket, api, a, b, peer, send, get daemon() { return daemon; }, async restart() { await daemon.close(); daemon = await startDaemon(); } };
}
function stream(socket, after_seq) {
  const conn = connect(socket); const events = []; let buf = '';
  conn.setEncoding('utf8'); conn.on('error', () => {});
  conn.on('connect', () => conn.write(JSON.stringify({ method: 'subscribe', after_seq }) + '\n'));
  conn.on('data', chunk => { buf += chunk; while (buf.includes('\n')) { const i = buf.indexOf('\n'); events.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
  return { conn, events };
}

test('inspection: capability discovery, retained identities, validation and structured errors on the socket', async t => {
  const f = await setup(t);
  const hello = await f.api('hello');
  assert.equal(hello.api, 1); assert.match(hello.version, /^\d+\.\d+\.\d+/);
  assert.ok(hello.methods.includes('messages')); assert.ok(hello.methods.includes('subscribe'));
  assert.equal(hello.limits.body_max, 16384); assert.equal(hello.limits.hop, f.daemon.router.limits.hop);
  assert.equal(hello.tested.codex, '0.162.x'); assert.equal(hello.tested.grok, '1.0.52');
  f.daemon.store.leave(f.b.id);
  assert.ok(!(await f.api('endpoints')).some(e => e.id === f.b.id));
  const left = (await f.api('endpoints', { include_left: true })).find(e => e.id === f.b.id);
  assert.equal(left.name, 'recipient'); assert.equal(left.joined, false); assert.ok(left.left_at > 0);
  assert.equal(left.activity, 'unknown'); assert.equal(left.pid, process.pid);
  assert.deepEqual(await f.api('candidates'), []);
  assert.deepEqual((await f.api('messages')).messages, []);
  for (const [method, args, code] of [['bogus', {}, 'UNKNOWN_METHOD'], ['trace', { id: 'missing' }, 'UNKNOWN_MESSAGE'],
    ['messages', { after_seq: -1 }, 'INVALID_ARGUMENT'], ['messages', { limit: 0 }, 'INVALID_ARGUMENT'],
    ['endpoints', { include_left: 'yes' }, 'INVALID_ARGUMENT']]) {
    await assert.rejects(f.api(method, args), e => e.code === code);
  }
  assert.equal((await f.api('status')).paused, true, 'legacy client helpers still work');
});

test('cursor: migration, pagination, conversation filtering, changes and restart preserve cursors', async t => {
  const f = await setup(t);
  const ids = [f.send('1').id, f.send('2').id, f.send('3').id];
  let page = await f.api('messages', { limit: 1 }); const seen = [page.messages[0].id];
  while (page.more) { page = await f.api('messages', { after_seq: page.seq, limit: 1 }); seen.push(...page.messages.map(m => m.id)); }
  assert.deepEqual(seen, ids);
  const cursor = page.seq;
  f.daemon.store.patch(ids[0], { state: 'unknown', reason: 'uncertain' });
  const changed = await f.api('messages', { after_seq: cursor });
  assert.deepEqual(changed.messages.map(m => m.id), [ids[0]]); assert.ok(changed.seq > cursor);
  const filtered = await f.api('messages', { conversation: changed.messages[0].conversation_id });
  assert.deepEqual(filtered.messages.map(m => m.id), [ids[0]]);
  await f.restart();
  const replay = await f.api('messages', { after_seq: cursor });
  assert.equal(replay.messages[0].state, 'unknown'); assert.equal(replay.messages[0].id, ids[0]);
  assert.deepEqual((await f.api('messages', { after_seq: replay.seq })).messages, []);
  // A real pre-API schema, not a new Store pretending to be a migration fixture.
  const path = join(f.dir, 'legacy.sqlite'); const legacy = new DatabaseSync(path);
  legacy.exec(`CREATE TABLE messages(id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL,in_reply_to TEXT,kind TEXT NOT NULL,
    from_id TEXT NOT NULL,from_gen INTEGER NOT NULL,to_id TEXT NOT NULL,to_gen INTEGER NOT NULL,body TEXT NOT NULL,hop INTEGER NOT NULL,
    created INTEGER NOT NULL,expires_at INTEGER NOT NULL,state TEXT NOT NULL,reason TEXT,turn_id TEXT,request_state TEXT);
    INSERT INTO messages VALUES('old','conv',NULL,'notification','from',1,'to',1,'retained',0,1,9999999999999,'delivered',NULL,NULL,NULL);`);
  legacy.close();
  let store = new Store(path);
  const migrated = store.changes(0, 1); assert.equal(migrated.messages[0].body, 'retained'); assert.ok(migrated.messages[0].updated_seq > 0);
  const seq = migrated.seq; store.close(); store = new Store(path);
  assert.deepEqual(store.changes(seq, 1).messages, []); store.close();
});
