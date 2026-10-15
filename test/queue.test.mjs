// Queue owner: a slow native submission must not stop unrelated sessions' delivery.
// Router policy tests use immediate adapters, so cannot detect sequential-await regressions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../dist/store.js';
import { Router } from '../dist/router.js';
import { setTimeout as sleep } from 'node:timers/promises';
test('delivery isolation: a blocked native endpoint does not block another endpoint', async () => {
  const store = new Store(':memory:'); const router = new Router(store);
  const peer = native => store.join({ native, name: native, harness: 'codex', cwd: '/same', seen: Date.now(), binding: native });
  const a = peer('sender'), b = peer('blocked'), c = peer('other');
  const first = router.send(a.id, 'first', { to: b.id, kind: 'notification', body: 'wait' });
  const second = router.send(a.id, 'second', { to: c.id, kind: 'notification', body: 'proceed' });
  let release; const wait = new Promise(r => { release = r; });
  router.adapters.set('codex', { async deliver(endpoint) { if (endpoint.id === b.id) await wait; return { state: 'delivered' }; } });
  const ticking = router.tick();
  try {
    await sleep(20);
    assert.equal(store.message(first.id).state, 'unknown');
    assert.equal(store.message(second.id).state, 'delivered');
  } finally { release(); await ticking; store.close(); }
});
