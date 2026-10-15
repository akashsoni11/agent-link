#!/usr/bin/env node
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Store } from './store.js';
import { Router } from './router.js';
import { listen, privateDirectory, removeOwnedSocket } from './ipc.js';
import { stateDir, toolSocket } from './paths.js';

/** Local owner-control endpoint. Native adapters enroll senders; callers cannot enroll themselves. */
export async function startDaemon() {
  const dir = stateDir(); await privateDirectory(dir);
  // Bind first: a second daemon must not open/recover a database currently being submitted to.
  let store: Store | undefined;
  let router: Router | undefined;
  const server = await listen(toolSocket(), async request => {
    if (!store || !router) throw new Error('daemon is starting');
    switch (request.method) {
      case 'list': return store.endpoints().filter(e => e.joined);
      case 'pause': store.pause(true); return { paused: true };
      case 'resume': store.pause(false); return { paused: false };
      case 'trace': return request.id ? { message: store.message(request.id), attempts: store.db.prepare('SELECT * FROM attempts WHERE message_id=?').all(request.id) } : store.messages();
      case 'status': return { paused: store.paused(), endpoints: store.endpoints().length,
        queued: store.messages().filter(m => m.state === 'queued').length,
        unknown: store.messages().filter(m => m.state === 'unknown').length,
        readiness: 'routing core only; native discovery/delivery not enabled' };
      case 'tool': {
        const meta = request.meta;
        const native = meta?.['x-codex-turn-metadata']?.thread_id;
        const e = store.endpoints().find(e => e.harness === 'codex' && e.native === native && e.joined);
        if (!native || !meta?.callId || !e) throw new Error('Codex thread is not joined; embedded, exec and helper threads cannot use agent-link');
        const args = request.args ?? {};
        switch (request.tool) {
          case 'list_agents': return store.endpoints().filter(p => p.joined && (!args.filter || p.name.includes(args.filter)));
          case 'send': return router.send(e.id, `${native}:${meta.callId}`, args);
          case 'reply': return router.reply(e.id, `${native}:${meta.callId}`, args.message_id, args.body);
          case 'message_status': return router.status(e.id, args.message_id);
          default: throw new Error('unknown tool');
        }
      }
      default: throw new Error('unknown owner-control method');
    }
  });
  const inode = (await lstat(toolSocket())).ino;
  try { store = new Store(join(dir, 'mail.sqlite')); router = new Router(store); }
  catch (error) { server.close(); await removeOwnedSocket(toolSocket(), inode); throw error; }
  const timer = setInterval(() => { void router!.tick().catch(e => console.error(String(e))); }, 500);
  let stopping = false;
  async function close() {
    if (stopping) return; stopping = true;
    clearInterval(timer); await new Promise<void>(resolve => server.close(() => resolve()));
    store?.close(); await removeOwnedSocket(toolSocket(), inode);
  }
  return { store, router, close };
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  startDaemon().then(daemon => {
    console.log(`agent-linkd listening on ${toolSocket()} (routing core; adapters pending)`);
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void daemon.close(); });
  }).catch(error => { console.error(String(error)); process.exitCode = 1; });
}
