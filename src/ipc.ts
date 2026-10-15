import { connect, createServer, type Server } from 'node:net';
import { chmod, lstat, mkdir, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';

export async function privateDirectory(dir: string) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const s = await lstat(dir);
  if (!s.isDirectory() || s.isSymbolicLink() || s.uid !== process.getuid?.() || (s.mode & 0o077))
    throw new Error(`not a private owned directory: ${dir}`);
}
export async function listen(socket: string, handler: (request: any) => Promise<unknown>): Promise<Server> {
  await privateDirectory(dirname(socket));
  // Never unlink an unknown socket (including another live daemon's).
  const exists = await lstat(socket).then(() => true, e => { if (e.code === 'ENOENT') return false; throw e; });
  if (exists) throw new Error(`socket already exists; inspect its owner before removing: ${socket}`);
  const server = createServer({ allowHalfOpen: true }, conn => {
    let buf = ''; let served = false;
    conn.setEncoding('utf8'); conn.setTimeout(10_000, () => conn.destroy());
    conn.on('error', () => {});
    conn.on('data', chunk => {
      buf += chunk;
      if (Buffer.byteLength(buf) > 128 * 1024) { conn.destroy(); return; }
      if (!buf.includes('\n') || served) return;
      served = true;
      void (async () => {
        try { const result = await handler(JSON.parse(buf.slice(0, buf.indexOf('\n')))); conn.end(JSON.stringify({ result }) + '\n'); }
        catch (error) { conn.end(JSON.stringify({ error: String(error) }) + '\n'); }
      })();
    });
    conn.on('end', () => { if (!served) conn.end(); });
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(socket, resolve); });
  await chmod(socket, 0o600);
  return server;
}
export async function removeOwnedSocket(socket: string, inode: number) {
  const s = await lstat(socket).catch(() => undefined);
  if (s?.isSocket() && s.ino === inode && s.uid === process.getuid?.()) await unlink(socket);
}
export function call(socket: string, request: unknown, timeout = 5000): Promise<any> {
  return new Promise((resolve, reject) => {
    const conn = connect(socket); let buf = '';
    conn.setEncoding('utf8');
    conn.setTimeout(timeout, () => conn.destroy(new Error('agent-link tool endpoint timed out')));
    conn.on('error', reject);
    conn.on('connect', () => conn.write(JSON.stringify(request) + '\n'));
    conn.on('data', chunk => {
      buf += chunk;
      if (Buffer.byteLength(buf) > 4 * 1024 * 1024) { conn.destroy(new Error('response too large')); return; }
      if (!buf.includes('\n')) return;
      try {
        const response = JSON.parse(buf.slice(0, buf.indexOf('\n')));
        if (response.error) reject(new Error(response.error)); else resolve(response.result);
      } catch (error) { reject(error); }
      conn.destroy();
    });
    conn.on('end', () => { if (!buf.includes('\n')) reject(new Error('endpoint closed without a result')); });
  });
}
