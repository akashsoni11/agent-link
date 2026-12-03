// Same-behavior evidence for a Codex release while the live checks fail on every release (2026-12-03: idle TUIs open
// threads lazily, busy agents pull their inbox). Runs live-codex.mjs --lifecycle and --resume-fork on a candidate and
// on an already admitted baseline, then requires that the candidate passes every step the baseline passes and stops at
// the same step for the same cause. Also runs tui-steady.mjs (no --joins) against the owner's running daemon.
// Usage: node scripts/live-same-as.mjs <candidate> <baseline>   (needs `npm run build`; both binaries on disk)
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, symlinkSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import assert from 'node:assert/strict';
import { codexAdmitted } from '../dist/admitted.js';

const [candidate, baseline] = process.argv.slice(2);
assert.ok(candidate && baseline, 'usage: live-same-as.mjs <candidate> <baseline>');
const packages = process.env.CODEX_PACKAGES ?? join(homedir(), '.codex', 'packages');
function binary(v) {
  for (const install of ['standalone', 'app-server-daemon']) {
    const d = (() => { try { return readdirSync(join(packages, install, 'releases')).find(d => d.startsWith(`${v}-`)); } catch { return undefined; } })();
    if (d) return join(packages, install, 'releases', d, 'bin', 'codex');
  }
  throw new Error(`no Codex ${v} binary under ${packages}`);
}
// PATH shims stay inside the project, under .build/t like the live scripts' own state.
mkdirSync(resolve('.build/t'), { recursive: true }); const shims = mkdtempSync(resolve('.build/t', 'same-'));
process.on('exit', () => rmSync(shims, { recursive: true, force: true }));
function run(version, mode) {
  const shim = join(shims, version); mkdirSync(shim, { recursive: true });
  try { symlinkSync(binary(version), join(shim, 'codex')); } catch { /* already linked */ }
  // A release only the watcher admitted is admitted here the way the watcher's own runs admit it; a built-in one is not.
  const env = { ...process.env, PATH: `${shim}:${process.env.PATH}` };
  if (!codexAdmitted(version, [])) env.AGENT_LINK_QUALIFY = version; else delete env.AGENT_LINK_QUALIFY;
  const r = spawnSync(process.execPath, ['scripts/live-codex.mjs', `--${mode}`], { env, encoding: 'utf8', timeout: 10 * 60_000 });
  const out = `${r.stdout}\n${r.stderr}`;
  const steps = [...out.matchAll(/^([a-z-]+) \{/gm)].map(m => m[1]);
  const failed = /^FAIL /m.test(out) || r.status !== 0;
  const at = [...out.matchAll(/live-codex\.mjs:(\d+):\d+/g)].at(-1)?.[1]; // the top-level caller frame
  const evidence = /^Evidence: (.+)$/m.exec(out)?.[1];
  let inbox;
  if (evidence) {
    inbox = execFileSync('sqlite3', [join(evidence, 'mail.sqlite'),
      "select coalesce(a.outcome,'none') from messages m left join attempts a on a.message_id = m.id where m.body like 'Reply with exactly %_AFTER_APPROVAL'"], { encoding: 'utf8' }).trim() || undefined;
  }
  const result = { version, mode, steps, failed, at: failed ? at : undefined, inbox, evidence, qualified: Boolean(env.AGENT_LINK_QUALIFY) };
  console.log(JSON.stringify(result));
  return result;
}

const steady = spawnSync(process.execPath, ['scripts/tui-steady.mjs'], { encoding: 'utf8', timeout: 2 * 60_000 });
console.log(`steady ${steady.status} ${/^\{.*\}$/m.exec(steady.stdout)?.[0]}`);
assert.equal(steady.status, 0, 'steady TUI check (no --joins) failed against the running daemon');

for (const mode of ['lifecycle', 'resume-fork']) {
  const c = run(candidate, mode), b = run(baseline, mode);
  assert.equal(c.qualified, false, `${candidate} must be admitted by the shipped gate, without a qualifying override`);
  assert.ok(c.steps.includes('first-joined'), `${candidate} ${mode}: no TUI joined`);
  for (const step of b.steps) assert.ok(c.steps.includes(step), `${candidate} ${mode}: missing step ${step} that ${baseline} passed`);
  assert.equal(c.failed, b.failed, `${mode}: ${candidate} failed=${c.failed}, ${baseline} failed=${b.failed}`);
  if (b.failed) assert.equal(c.at, b.at, `${mode}: ${candidate} stopped at live-codex.mjs:${c.at}, ${baseline} at :${b.at}`);
  if (mode === 'lifecycle' && b.failed) assert.equal(c.inbox, b.inbox, `lifecycle: queued request outcome ${c.inbox} vs ${b.inbox}`);
  console.log(`SAME ${mode}: ${candidate} = ${baseline} (${b.failed ? `both stop at live-codex.mjs:${b.at}${b.inbox ? `, queued request read via ${b.inbox}` : ''}` : 'both pass'})`);
}
console.log('RESULT: same live behavior');
