import { lstat, readFile, writeFile, unlink, rename } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { processStart } from './peers.js';
import { removeOwnedSocket } from './ipc.js';

/** Recovery only removes exact recorded socket inodes owned by a proven-dead daemon. */
export async function acquireLock(dir: string) {
  const path = join(dir, 'daemon.json');
  const prior = await lstat(path).catch(e => { if (e.code === 'ENOENT') return; throw e; });
  if (prior) {
    if (!prior.isFile() || prior.isSymbolicLink() || prior.uid !== process.getuid?.()) throw new Error('unsafe daemon ownership record');
    const record = JSON.parse(await readFile(path, 'utf8'));
    if (!Number.isSafeInteger(record.pid) || typeof record.start !== 'string' || !record.owner) throw new Error('invalid daemon ownership record; inspect manually');
    if (processStart(record.pid) === record.start) throw new Error('agent-linkd is already running');
    for (const entry of record.sockets ?? []) {
      if (dirname(entry.path) !== dir || !Number.isSafeInteger(entry.inode)) throw new Error('invalid recorded socket');
      await removeOwnedSocket(entry.path, entry.inode);
    }
    const current = await lstat(path);
    if (current.ino !== prior.ino) throw new Error('daemon record changed concurrently');
    await unlink(path);
  }
  const record = { pid: process.pid, start: processStart(process.pid)!, owner: randomUUID(), sockets: [] as { path: string; inode: number }[] };
  await writeFile(path, JSON.stringify(record), { flag: 'wx', mode: 0o600 });
  return {
    async socket(socket: string) {
      record.sockets.push({ path: socket, inode: (await lstat(socket)).ino });
      const temporary = `${path}.${record.owner}.tmp`;
      await writeFile(temporary, JSON.stringify(record), { flag: 'wx', mode: 0o600 });
      await rename(temporary, path);
    },
    async release() {
      const current = JSON.parse(await readFile(path, 'utf8').catch(() => '{}'));
      if (current.owner === record.owner) await unlink(path);
    },
  };
}
