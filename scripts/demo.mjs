// Offline mailbox demonstration, NOT evidence of native harness integration.
import { mkdtempSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { Store } from '../dist/store.js';
import { Router } from '../dist/router.js';
const base = resolve('.build/runtime');
const { mkdirSync } = await import('node:fs');
mkdirSync(base, { recursive: true, mode: 0o700 });
const dir = mkdtempSync(join(base, 'demo-'));
const store = new Store(join(dir, 'mail.sqlite'));
try {
  const peer = native => store.join({ native, name: `demo-${native}`, harness: 'codex', cwd: process.cwd(), binding: native, seen: Date.now() });
  const a = peer('sender'), b = peer('receiver');
  const router = new Router(store);
  const accepted = router.send(a.id, 'demo-send', { to: b.id, body: 'Please report the answer 42.', kind: 'request' });
  router.adapters.set('codex', { async deliver(endpoint, message, text) {
    console.log(`Offline adapter: ${endpoint.name} receives ${message.id}\n${text}\n`);
    return { state: 'delivered', turn: `demo-turn-${message.id}` };
  } });
  console.log('OFFLINE DEMO — no model calls, native sessions, registry edits or user configuration changes.');
  console.log('Accepted (stored):', accepted);
  await router.tick();
  router.completed(accepted.id, `demo-turn-${accepted.id}`, '42', true);
  await router.tick();
  console.log(JSON.stringify(store.messages().map(m => ({ id: m.id, state: m.state, reply_to: m.in_reply_to, request: m.request_state, body: m.body })), null, 2));
  if (store.messages().length !== 2 || store.message(accepted.id).request_state !== 'answered') throw new Error('demo did not complete');
} finally { store.close(); rmSync(dir, { recursive: true }); }
