#!/usr/bin/env node
import { lstat, readFile, open } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { Store, type Endpoint } from './store.js';
import { Router } from './router.js';
import { listen, privateDirectory, removeOwnedSocket } from './ipc.js';
import { stateDir, toolSocket } from './paths.js';
import { Codex } from './codex.js';
import { Peers } from './peers.js';
import { Stubs } from './stubs.js';
import { acquireLock } from './lock.js';

export type Configuration = {
  codex?: false | { backend?: string };
  peers?: false | { registry?: string; socketDir?: string };
  grok?: false;
};
async function configuration(): Promise<Configuration> {
  try { return JSON.parse(await readFile(join(stateDir(), 'config.json'), 'utf8')); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}; throw error; }
}
export async function startDaemon() {
  const dir = stateDir(); await privateDirectory(dir);
  const config = await configuration();
  const lock = await acquireLock(dir);
  let store: Store | undefined; let router: Router | undefined;
  let peers: Peers | undefined; let stubs: Stubs | undefined; let codex: Codex | undefined;
  let ready = false; let stopping = false;
  const server = await listen(toolSocket(), async request => {
    if (!store || !router || !ready) throw new Error('daemon is starting');
    switch (request.method) {
      case 'list': return store.endpoints().filter(e => e.joined);
      case 'pause': store.pause(true); return { paused: true };
      case 'resume': store.pause(false); return { paused: false };
      case 'trace': return request.id ? { message: store.message(request.id), attempts: store.db.prepare('SELECT * FROM attempts WHERE message_id=?').all(request.id), notices: store.db.prepare('SELECT * FROM notices WHERE message_id=?').all(request.id) } : store.messages();
      case 'status': return { paused: store.paused(), endpoints: store.endpoints().filter(e => e.joined).length,
        queued: store.messages().filter(m => m.state === 'queued').length,
        unknown: store.messages().filter(m => m.state === 'unknown').length,
        proxy: codex ? join(dir, 'codex.sock') : null,
        readiness: { codex: !!codex, peers: !!peers, grok: false } };
      case 'tool': {
        const meta = request.meta;
        const native = meta?.['x-codex-turn-metadata']?.thread_id;
        if (typeof native !== 'string' || typeof meta?.callId !== 'string' ||
            (meta.threadId && meta.threadId !== native)) throw new Error('missing or inconsistent harness-set Codex thread/call metadata');
        const e = store.endpoints().find(e => e.harness === 'codex' && e.native === native && e.joined);
        if (!e) throw new Error('Codex thread is not joined; start a visible TUI through the agent-link launcher. Embedded, exec, helper and direct-upstream threads cannot use agent-link');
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
  }).catch(async error => { await lock.release(); throw error; });
  await lock.socket(toolSocket());
  const inode = (await lstat(toolSocket())).ino;
  let interval: NodeJS.Timeout | undefined; let active: Promise<void> = Promise.resolve();
  try {
    // Bind first: another daemon must not open/recover this database during a submission.
    const db = await open(join(dir, 'mail.sqlite'), 'a', 0o600); await db.close();
    store = new Store(join(dir, 'mail.sqlite')); router = new Router(store);
    for (const e of store.endpoints()) if (e.harness !== 'service') store.leave(e.id);
    const service = store.join({ native: 'agent-link-status', harness: 'service', name: 'agent-link', cwd: process.cwd(), binding: 'local-service', seen: Date.now() });
    if (config.peers !== false) {
      const registry = config.peers?.registry ?? join(homedir(), '.claude', 'sessions');
      const dirs = [join(tmpdir(), 'cc-socks'), `/tmp/cc-socks`, `/tmp/cc-socks-${process.getuid?.()}`];
      let socketDir = config.peers?.socketDir;
      if (!socketDir) {
        for (const dir of dirs) {
          const stat = await lstat(dir).catch(() => undefined);
          if (stat?.isDirectory() && stat.uid === process.getuid?.() && !(stat.mode & 0o077)) { socketDir = dir; break; }
        }
        socketDir ??= `/tmp/cc-socks-${process.getuid?.()}`;
      }
      peers = new Peers(store, registry, [...dirs, socketDir], id => stubs?.socket(id));
      stubs = new Stubs(router, peers, registry, socketDir);
      router.adapters.set('claude', peers); router.adapters.set('pi', peers);
    }
    if (config.codex !== false) {
      codex = new Codex(store, router, join(dir, 'codex.sock'), config.codex?.backend ?? join(homedir(), '.codex', 'app-server-control', 'app-server-control.sock'));
      await codex.start(); await lock.socket(join(dir, 'codex.sock')); router.adapters.set('codex', codex);
    }
    let running = false; let lastDiscovery = 0;
    const tick = async () => {
      if (running || stopping) return; running = true;
      try {
        if (Date.now() - lastDiscovery > 2000) {
          await peers?.refresh(); await stubs?.refresh(); lastDiscovery = Date.now();
        }
        codex?.flush(); router!.expire(); router!.drainNotices(service);
        await router!.tick(); codex?.flush();
      } finally { running = false; }
    };
    ready = true;
    await tick();
    interval = setInterval(() => { active = tick().catch(e => console.error(String(e))); }, 300);
  } catch (error) {
    stopping = true; await codex?.close(); await stubs?.close(); server.close(); store?.close();
    await removeOwnedSocket(toolSocket(), inode); await lock.release(); throw error;
  }
  async function close() {
    if (stopping) return; stopping = true;
    if (interval) clearInterval(interval);
    await codex?.close(); await active; await stubs?.close();
    await new Promise<void>(resolve => server.close(() => resolve()));
    store?.close(); await removeOwnedSocket(toolSocket(), inode); await lock.release();
  }
  return { store, router, close };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startDaemon().then(daemon => {
    console.log(`agent-linkd listening on ${toolSocket()}`);
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void daemon.close(); });
  }).catch(error => { console.error(String(error)); process.exitCode = 1; });
}
