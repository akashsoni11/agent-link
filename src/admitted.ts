import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Codex releases admitted by hand on schema, launcher and live evidence (docs/findings-*-codex-*.md). */
export const BUILTIN_CODEX = ['0.162.x', '0.163.x', '0.164.x'];
/** Exact releases the watcher (src/codex-watch.ts) admitted on the same evidence. */
export type Admission = { version: string; admitted_at: string; evidence: string };
export const admittedFile = (state: string) => join(state, 'codex-admitted.json');

/** Unreadable or malformed means nothing extra is admitted; the built-in range still applies. */
export function readAdmitted(file: string | undefined): Admission[] {
  if (!file) return [];
  try {
    const list = JSON.parse(readFileSync(file, 'utf8')).versions;
    return Array.isArray(list) ? list.filter(a => typeof a?.version === 'string' && /^\d+\.\d+\.\d+$/.test(a.version)) : [];
  } catch { return []; }
}
/** "0.163.x" admits any 0.163 patch; anything else is exact. */
export const matches = (version: string, pattern: string) =>
  pattern.endsWith('.x') ? version.startsWith(pattern.slice(0, -1)) : version === pattern;
export const codexAdmitted = (version: unknown, extra: Admission[]) => typeof version === 'string' &&
  [...BUILTIN_CODEX, ...extra.map(a => a.version)].some(p => matches(version, p));
const parts = (v: string) => v.split('.').map(n => n === 'x' ? -1 : Number(n));
export const compareVersions = (a: string, b: string) => {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};
/** The newest admitted release, one pattern as Loadout's SetupChecks matches it. */
export const testedCodex = (extra: Admission[]) =>
  [...BUILTIN_CODEX, ...extra.map(a => a.version)].sort(compareVersions).at(-1)!;
/** The refusal names the full admitted set so the owner sees what would join. */
export const admittedRange = (extra: Admission[]) =>
  [`${BUILTIN_CODEX[0]}–${BUILTIN_CODEX.at(-1)}`, ...extra.map(a => a.version).sort(compareVersions)].join(', ');
