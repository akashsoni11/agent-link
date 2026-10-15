import { execFile } from 'node:child_process';
import type { Socket } from 'node:net';

function lsof(args: string[]): Promise<string> {
  return new Promise(resolve => execFile('lsof', args, { timeout: 3000, maxBuffer: 16 * 1024 * 1024 },
    (_error, stdout) => resolve(String(stdout ?? ''))));
}
/** Node has no LOCAL_PEERPID API. On macOS, match BOTH ends of the accepted Unix
 * socket using kernel addresses from lsof. Never infer identity from cwd or a process name.
 * Failure/ambiguity is null. On other platforms leave it null until a native API is available. */
export async function peerPid(socket: Socket): Promise<number | null> {
  if (process.platform !== 'darwin') return null;
  const fd = (socket as any)._handle?.fd;
  if (!Number.isSafeInteger(fd)) return null;
  const own = await lsof(['-U', '-n', '-P', '-a', '-p', String(process.pid), '-d', String(fd), '-F', 'pfdn']);
  const address = /^d(0x[0-9a-f]+)$/m.exec(own)?.[1];
  if (!address || socket.destroyed) return null;
  const all = await lsof(['-U', '-n', '-P', '-F', 'pfdn']);
  let pid = 0; const matches = new Set<number>();
  for (const line of all.split('\n')) {
    if (line[0] === 'p') pid = Number(line.slice(1));
    // The accepted end is printed with the listener's path; the connecting end
    // is printed as -><accepted kernel address>, not the listener's address.
    if (line === `n->${address}` && pid > 0) matches.add(pid);
  }
  return !socket.destroyed && (socket as any)._handle?.fd === fd && matches.size === 1 ? [...matches][0] : null;
}
