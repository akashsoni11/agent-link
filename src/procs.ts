import { execFile, execFileSync } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

/** Process and tmux helpers shared by the spawn CLI and the daemon (whose launchd PATH is minimal: absolute paths only). */
export type Run = { code: number; stdout: string; stderr: string };
export const run = (command: string, args: string[], timeout = 15_000) => new Promise<Run>(done =>
  execFile(command, args, { timeout, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) =>
    done({ code: error ? typeof (error as any).code === 'number' ? (error as any).code : 1 : 0, stdout: String(stdout), stderr: String(stderr) })));
const PS = '/bin/ps';

/** First executable on PATH, as the launcher's `command codex` finds it (inside Superset, Superset's wrapper). */
export function which(name: string) {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!dir) continue;
    const file = join(dir, name);
    if (executable(file)) return file;
  }
}
export function executable(file: string) {
  try { if (statSync(file).isFile()) { accessSync(file, constants.X_OK); return true; } } catch { /* not runnable */ }
  return false;
}
/** pid -> parent pid for every process, from one `ps` snapshot. */
export function processes() {
  const table = new Map<number, number>();
  for (const line of execFileSync(PS, ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).split('\n')) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (pid) table.set(pid, ppid);
  }
  return table;
}
export function descendants(root: number, table = processes()) {
  const out: number[] = []; const queue = [root];
  while (queue.length) {
    const parent = queue.shift()!;
    for (const [pid, ppid] of table) if (ppid === parent && !out.includes(pid) && pid !== root) { out.push(pid); queue.push(pid); }
  }
  return out;
}
export function ancestors(pid = process.pid, table = processes()) {
  const out: number[] = [];
  for (let p = table.get(pid); p && p > 1 && !out.includes(p); p = table.get(p)) out.push(p);
  return out;
}
export const alive = (pid: number | null | undefined) => {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
};
/** Commands Codex ran for this thread carry CODEX_THREAD_ID; `ps -E` shows it for non-platform binaries only. */
export function threadProcesses(thread: string) {
  const out: number[] = []; const mark = `CODEX_THREAD_ID=${thread}`; const self = new Set([process.pid, ...ancestors()]);
  try {
    for (const line of execFileSync(PS, ['-A', '-E', '-ww', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n')) {
      const at = line.indexOf(mark);
      if (at < 0 || !/^(\s|$)/.test(line.slice(at + mark.length))) continue;
      const pid = Number(line.trim().split(/\s+/)[0]);
      if (pid && !self.has(pid)) out.push(pid);
    }
  } catch { /* best effort */ }
  return out;
}
/** SIGTERM each root's whole tree (children first), then SIGKILL what is left; returns what is still alive. */
export async function stopTrees(roots: number[]) {
  const table = processes(); const all: number[] = [];
  for (const root of roots) if (alive(root)) for (const pid of [...descendants(root, table).reverse(), root]) if (!all.includes(pid)) all.push(pid);
  const signal = (s: NodeJS.Signals) => { for (const pid of all) try { process.kill(pid, s); } catch { /* already gone */ } };
  signal('SIGTERM');
  for (let i = 0; i < 30 && all.some(alive); i++) await sleep(100);
  if (all.some(alive)) { signal('SIGKILL'); for (let i = 0; i < 20 && all.some(alive); i++) await sleep(100); }
  return { stopped: all.filter(pid => !alive(pid)), alive: all.filter(alive) };
}
/** tmux by an absolute binary and, when known, the exact server socket the worker was created on. */
export const tmux = (bin: string, socket?: string | null) => (...args: string[]) => run(bin, [...(socket ? ['-S', socket] : []), ...args]);
/** A pane is alive only if it still exists and its process has not exited (the session may outlive it). */
export async function paneAlive(bin: string, socket: string | null, pane: string) {
  const r = await tmux(bin, socket)('display-message', '-p', '-t', pane, '#{pane_id} #{pane_dead}');
  return r.code === 0 && r.stdout.trim() === `${pane} 0`;
}
