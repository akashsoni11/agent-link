import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, chmod, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { scanPeers, processStart, Peers } from '../dist/peers.js';
import { Store } from '../dist/store.js';

test('Linux peer discovery verifies native clock ticks and rejects stale process starts', { skip: process.platform !== 'linux' }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'al-peer-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const registry = join(root, 'r');
  await mkdir(registry, { mode: 0o700 });
  const socket = join(root, 'peer.sock');
  const server = createServer(c => { c.resume(); c.on('error', () => {}); });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(socket, resolve); });
  t.after(() => new Promise(resolve => server.close(resolve)));
  await chmod(socket, 0o600);
  const stat = await readFile(`/proc/${process.pid}/stat`, 'utf8');
  const ticks = stat.slice(stat.lastIndexOf(')') + 1).trim().split(/\s+/)[19];
  const entry = { pid: process.pid, sessionId: 'linux-claude', peerProtocol: 1,
    entrypoint: 'cli', procStart: ticks, messagingSocketPath: socket };
  const file = join(registry, `${process.pid}.json`);
  const scan = async start => {
    await writeFile(file, JSON.stringify({ ...entry, procStart: start }), { mode: 0o600 });
    const rejected = [];
    const peers = await scanPeers(registry, [root], row => rejected.push(row));
    return { peers, rejected };
  };
  const valid = await scan(ticks);
  assert.equal(valid.peers.length, 1);
  assert.equal(valid.peers[0].harness, 'claude');
  assert.equal(valid.peers[0].procStart, ticks);
  assert.deepEqual(valid.rejected, []);
  const stale = await scan(String(BigInt(ticks) + 1n));
  assert.equal(stale.peers.length, 0);
  assert.equal(stale.rejected[0].code, 'START_TIME_MISMATCH');
  assert.equal((await scan(processStart(process.pid))).peers.length, 1, 'legacy timestamps still work');
  const store = new Store(join(root, 'mail.sqlite'));
  t.after(() => store.close());
  const peers = new Peers(store, registry, [root], () => undefined);
  await peers.refresh();
  const endpoint = store.endpoints()[0];
  assert.equal(endpoint.binding, `${process.pid}:${ticks}:${socket}`);
  await scan(ticks);
  await peers.refresh();
  assert.equal(store.endpoint(endpoint.id).generation, endpoint.generation, 'timestamp and tick records bind to the same process');
});
