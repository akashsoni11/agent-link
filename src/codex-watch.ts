// Codex auto-qualification: when Codex's install changes, qualify the new release on the same evidence as the
// hand approvals (scripts/compare-codex.mjs, scripts/tui-steady.mjs --joins, scripts/live-codex.mjs) and admit it
// by writing <state>/codex-admitted.json, which the running daemon re-reads. A protocol difference never admits;
// it waits for the owner. Any other failure is retried on the next run.
// Usage: node dist/codex-watch.js [--force <version>] [--baseline <version>] [--reset <version>]
import { spawn } from 'node:child_process';
import { cpSync, linkSync, createWriteStream, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync,
  readlinkSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync, appendFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { readAdmitted, admittedFile, codexAdmitted, compareVersions, type Admission } from './admitted.js';
import { stateDir } from './paths.js';

export type Candidate = { version: string; binary: string; daemon: boolean };
export type Outcome = { ok: boolean; differs?: boolean; skipped?: boolean; detail: string; surface?: string };
export type Context = { state: string; root: string; packages: string; baseline?: string; runDir: string };
export type Step = { name: string; run: (c: Candidate, ctx: Context) => Promise<Outcome> };
export type Entry = { state: 'admitted' | 'needs-owner' | 'retrying'; failures: number; attempts: number; last_run: string;
  reason: string; evidence?: string; notified?: boolean };
export type Options = { state: string; packages: string; root: string; steps?: Step[]; force?: string; baseline?: string;
  notify?: (title: string, body: string) => void | Promise<void>; settleMs?: number; log?: (line: string) => void };

/** Consecutive transient failures before the owner hears about them; retries continue after that. */
export const NOTIFY_AFTER = 3;
const SURFACE_FILES = ['codex_app_server_protocol.v2.schemas.json', 'codex_app_server_protocol.schemas.json',
  'ClientRequest.json', 'ServerNotification.json', 'ServerRequest.json', 'help.txt', 'version.txt'];
const INSTALLS = ['app-server-daemon', 'standalone'];
const release = (dir: string) => /^(\d+\.\d+\.\d+)-/.exec(basename(dir))?.[1];

/** The releases Codex runs now: what the managed daemon and the standalone CLI's `current` links point at. */
export function installed(packages: string): Candidate[] {
  const found = new Map<string, Candidate>();
  for (const install of INSTALLS) {
    let target: string;
    try { target = readlinkSync(join(packages, install, 'current')); } catch { continue; }
    const version = release(target);
    if (!version) continue;
    const old = found.get(version);
    found.set(version, { version, binary: old?.binary ?? join(target, 'bin', 'codex'), daemon: Boolean(old?.daemon) || install === 'app-server-daemon' });
  }
  return [...found.values()];
}
/** Every release still on disk, plus every saved surface: what a comparison can use as its baseline. */
export function comparable(packages: string, surfaces: string): string[] {
  const versions = new Set<string>();
  for (const install of INSTALLS) {
    try { for (const d of readdirSync(join(packages, install, 'releases'))) { const v = release(d); if (v) versions.add(v); } } catch { /* absent */ }
  }
  try { for (const v of readdirSync(surfaces)) if (/^\d+\.\d+\.\d+$/.test(v)) versions.add(v); } catch { /* none saved */ }
  return [...versions];
}
/** The newest admitted release below the candidate; failing that, the newest admitted one. */
export function baselineFor(candidate: string, available: string[], admitted: Admission[]): string | undefined {
  const usable = available.filter(v => v !== candidate && codexAdmitted(v, admitted)).sort(compareVersions);
  return usable.filter(v => compareVersions(v, candidate) < 0).at(-1) ?? usable.at(-1);
}

function run(ctx: Context, name: string, args: string[], env: Record<string, string>, timeout: number): Promise<{ code: number | null; output: string }> {
  return new Promise(resolve => {
    const log = createWriteStream(join(ctx.runDir, `${name}.log`));
    const child = spawn(process.execPath, args, { cwd: ctx.root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const take = (d: Buffer) => { log.write(d); output = (output + d.toString()).slice(-65536); };
    child.stdout.on('data', take); child.stderr.on('data', take);
    const timer = setTimeout(() => { output += `\nTIMEOUT after ${timeout / 1000}s`; child.kill('SIGTERM'); setTimeout(() => child.kill('SIGKILL'), 5000).unref(); }, timeout);
    child.on('error', e => { output += `\n${e}`; });
    child.on('close', code => { clearTimeout(timer); log.end(); resolve({ code, output }); });
  });
}
const tail = (s: string, lines = 6) => s.trim().split('\n').slice(-lines).join('\n');

/** The hand-approval evidence, in order: protocol first (it decides differs vs not), then the real-TUI checks. */
export const defaultSteps: Step[] = [
  { name: 'compare', run: async (c, ctx) => {
    if (!ctx.baseline) return { ok: false, detail: 'no admitted Codex release on disk or saved to compare against' };
    const r = await run(ctx, 'compare', ['scripts/compare-codex.mjs', ctx.baseline, c.version],
      { AGENT_LINK_SURFACES: join(ctx.state, 'codex-surface'), CODEX_PACKAGES: ctx.packages }, 5 * 60_000);
    if (r.code === 0) return { ok: true, detail: `unchanged vs ${ctx.baseline}`, surface: /^SURFACE (.+)$/m.exec(r.output)?.[1] };
    const fails = r.output.split('\n').filter(l => l.startsWith('FAIL ')).map(l => l.slice(5));
    // Only a completed comparison that reports a difference waits for the owner; a crash (also exit 1) is retried.
    if (r.code === 1 && /^RESULT: differs$/m.test(r.output) && fails.length) return { ok: false, differs: true, detail: `differs from ${ctx.baseline}: ${fails.join('; ')}\n${fails.map(f => `FAIL ${f}`).join('\n')}` };
    return { ok: false, detail: `comparison could not run (exit ${r.code}): ${tail(r.output)}` };
  } },
  // Only meaningful for the release the owner's daemon serves: its threads report that version.
  { name: 'steady', run: async (c, ctx) => {
    if (!c.daemon) return { ok: true, skipped: true, detail: 'not the managed daemon release' };
    const r = await run(ctx, 'steady', ['scripts/tui-steady.mjs', '--joins'], { AGENT_LINK_QUALIFY: c.version }, 2 * 60_000);
    return r.code === 0 ? { ok: true, detail: 'real TUI joined through an isolated proxy' } : { ok: false, detail: `steady TUI check failed: ${tail(r.output)}` };
  } },
  ...(['lifecycle', 'resume-fork'] as const).map(mode => ({ name: mode, run: async (c: Candidate, ctx: Context): Promise<Outcome> => {
    // The isolated app-server is the candidate: `codex` resolves to it first.
    const shim = join(ctx.state, 'codex-watch', 'bin', c.version); mkdirSync(shim, { recursive: true });
    rmSync(join(shim, 'codex'), { force: true }); symlinkSync(c.binary, join(shim, 'codex'));
    const r = await run(ctx, mode, ['scripts/live-codex.mjs', `--${mode}`],
      { PATH: `${shim}:${process.env.PATH ?? ''}`, AGENT_LINK_QUALIFY: c.version }, 10 * 60_000);
    return r.code === 0 ? { ok: true, detail: `live ${mode} passed` } : { ok: false, detail: `live ${mode} failed: ${tail(r.output)}` };
  } })),
];

function readJSON<T>(file: string, fallback: T): T { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; } }
function writeAtomic(file: string, value: unknown) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`; writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 }); renameSync(tmp, file);
}
export const statusFile = (state: string) => join(state, 'codex-watch.json');
export const readStatus = (state: string): Record<string, Entry> => readJSON(statusFile(state), { versions: {} }).versions ?? {};

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e: any) { return e.code === 'EPERM'; } };
/** One exclusive run; a second concurrent run returns at once. The lock appears with its pid already written
 * (hard link of a complete file), so no reader ever sees it empty. A lock whose holder is dead is moved aside
 * before it is judged, so a racing run can never delete a lock that was just taken. */
export function lock(state: string): (() => void) | undefined {
  const file = join(state, 'codex-watch.lock'), mine = `${file}.${process.pid}.${randomUUID()}`;
  writeFileSync(mine, String(process.pid), { mode: 0o600 });
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      try { linkSync(mine, file); return () => { try { if (readFileSync(file, 'utf8') === String(process.pid)) unlinkSync(file); } catch { /* gone */ } }; }
      catch (e: any) { if (e.code !== 'EEXIST') throw e; }
      let held: number;
      try { held = Number(readFileSync(file, 'utf8')); } catch { continue; } // released meanwhile
      if (held && alive(held)) return undefined;
      const aside = `${file}.stale.${process.pid}.${randomUUID()}`;
      try { renameSync(file, aside); } catch { continue; } // another run moved it first
      const moved = Number(readFileSync(aside, 'utf8'));
      if (moved && alive(moved)) { try { linkSync(aside, file); } catch { /* a newer holder exists */ } unlinkSync(aside); return undefined; }
      unlinkSync(aside);
    }
    return undefined;
  } finally { unlinkSync(mine); }
}

export async function watchOnce(o: Options): Promise<void> {
  const log = o.log ?? (() => {});
  mkdirSync(o.state, { recursive: true, mode: 0o700 });
  const unlock = lock(o.state);
  if (!unlock) { log('another watcher run is in progress'); return; }
  try {
    const admitted = readAdmitted(admittedFile(o.state));
    const status = readStatus(o.state);
    const all = installed(o.packages);
    const candidates = o.force
      ? [all.find(c => c.version === o.force) ?? { version: o.force, binary: comparableBinary(o.packages, o.force), daemon: false }]
      : all.filter(c => !codexAdmitted(c.version, admitted));
    if (!candidates.length) { log(`nothing to qualify (running: ${all.map(c => c.version).join(', ') || 'none'})`); return; }
    for (const c of candidates) {
      const entry = status[c.version];
      if (entry?.state === 'needs-owner') { log(`${c.version}: waiting for the owner (${entry.reason.split('\n')[0]}); --reset ${c.version} to retry`); continue; }
      await settle(o, log);
      const runDir = join(o.state, 'codex-watch', 'runs', `${c.version}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
      mkdirSync(runDir, { recursive: true, mode: 0o700 });
      const ctx: Context = { state: o.state, root: o.root, packages: o.packages, runDir,
        baseline: o.baseline ?? baselineFor(c.version, comparable(o.packages, join(o.state, 'codex-surface')), admitted) };
      log(`${c.version}: qualifying against ${ctx.baseline ?? 'no baseline'} (evidence ${runDir})`);
      let failure: Outcome | undefined, surface: string | undefined, failed = '';
      if (!existsSync(c.binary)) { failure = { ok: false, detail: `binary missing: ${c.binary}` }; failed = 'install'; }
      for (const step of o.steps ?? defaultSteps) {
        if (failure) break;
        const outcome = await step.run(c, ctx).catch((e): Outcome => ({ ok: false, detail: String(e) }));
        log(`${c.version}: ${step.name} ${outcome.ok ? (outcome.skipped ? 'skipped' : 'pass') : 'FAIL'} — ${outcome.detail.split('\n')[0]}`);
        if (!outcome.ok) { failure = outcome; failed = step.name; }
        surface ??= outcome.surface;
      }
      const now = new Date().toISOString(), attempts = (entry?.attempts ?? 0) + 1;
      if (!failure) {
        if (surface) {
          const saved = join(o.state, 'codex-surface', c.version); mkdirSync(saved, { recursive: true, mode: 0o700 });
          for (const f of SURFACE_FILES) cpSync(join(surface, f), join(saved, f));
        }
        const list = readAdmitted(admittedFile(o.state)).filter(a => a.version !== c.version);
        writeAtomic(admittedFile(o.state), { versions: [...list, { version: c.version, admitted_at: now, evidence: runDir }] });
        status[c.version] = { state: 'admitted', failures: 0, attempts, last_run: now, reason: `passed against ${ctx.baseline}`, evidence: runDir };
        await o.notify?.(`Codex ${c.version} admitted`, `It passed agent-link's checks against ${ctx.baseline}; its sessions now join.`);
      } else if (failure.differs) {
        status[c.version] = { state: 'needs-owner', failures: 0, attempts, last_run: now, reason: failure.detail, evidence: runDir, notified: true };
        await o.notify?.(`Codex ${c.version} needs your review`, `Not admitted: its protocol ${failure.detail.split('\n')[0]}. Details: ${runDir}`);
      } else {
        const failures = (entry?.state === 'retrying' ? entry.failures : 0) + 1;
        status[c.version] = { state: 'retrying', failures, attempts, last_run: now, reason: `${failed}: ${failure.detail}`, evidence: runDir };
        if (failures === NOTIFY_AFTER) await o.notify?.(`Codex ${c.version} checks keep failing`,
          `${failed} failed ${failures} times in a row; agent-link keeps retrying. Last: ${failure.detail.split('\n')[0]}`);
      }
      log(`${c.version}: ${status[c.version].state}`);
      writeAtomic(statusFile(o.state), { versions: status });
    }
  } finally { unlock(); }
}
function comparableBinary(packages: string, version: string) {
  for (const install of INSTALLS) {
    try {
      const d = readdirSync(join(packages, install, 'releases')).find(d => d.startsWith(`${version}-`));
      if (d) return join(packages, install, 'releases', d, 'bin', 'codex');
    } catch { /* absent */ }
  }
  return join(packages, 'missing', version);
}
/** launchd fires as soon as an install link changes; give the updater time to finish. */
async function settle(o: Options, log: (s: string) => void) {
  const ms = o.settleMs ?? 120_000;
  for (const install of INSTALLS) {
    try {
      const age = Date.now() - lstatSync(join(o.packages, install, 'current')).mtimeMs;
      if (age < ms) { log(`waiting ${Math.ceil((ms - age) / 1000)}s for the ${install} update to settle`); await sleep(ms - age); }
    } catch { /* absent */ }
  }
}

export function notifier(): (title: string, body: string) => void {
  const file = process.env.AGENT_LINK_NOTIFY;
  if (file) return (title, body) => appendFileSync(file, JSON.stringify({ title, body, at: new Date().toISOString() }) + '\n');
  const quote = (s: string) => `"${s.replace(/[\\"]/g, c => `\\${c}`).replace(/\n/g, ' ')}"`;
  return (title, body) => {
    const child = spawn('osascript', ['-e', `display notification ${quote(body.slice(0, 240))} with title "agent-link" subtitle ${quote(title)}`], { stdio: 'ignore' });
    child.on('error', () => {});
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  const state = stateDir(), logFile = join(state, 'codex-watch.log');
  mkdirSync(state, { recursive: true, mode: 0o700 });
  const log = (line: string) => { const l = `${new Date().toISOString()} ${line}`; console.log(l); appendFileSync(logFile, l + '\n'); };
  const reset = flag('--reset');
  if (reset) {
    const status = readStatus(state); delete status[reset]; writeAtomic(statusFile(state), { versions: status }); log(`${reset}: status cleared`);
  } else {
    await watchOnce({ state, packages: process.env.CODEX_PACKAGES ?? join(homedir(), '.codex', 'packages'),
      root: dirname(dirname(fileURLToPath(import.meta.url))), force: flag('--force'), baseline: flag('--baseline'), notify: notifier(), log,
      settleMs: process.env.AGENT_LINK_SETTLE_MS !== undefined ? Number(process.env.AGENT_LINK_SETTLE_MS) : undefined })
      .catch(e => { log(`watcher error: ${e?.stack ?? e}`); process.exitCode = 1; });
  }
}
