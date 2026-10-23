# Brief: Codex auto-qualification watcher
**Started**: 2026-10-24 · **Owner's words**: "is there a way we can have some script, which monitors whenever there a newer update in codex, and then it work auntonomously to fix it, so that codex is always supproted ? kind of like a loop which say checks every few hours" — then: "Live model-turn checks also we can do, codex quota is more than enough, and superset is majority of the time opened, if any of these fail, they obviously we can let it check after some time"

## Goal
When Codex updates itself, agent-link qualifies the new version on its own, using the same evidence as the
manual 0.163/0.164 approvals (relied-upon protocol and launcher comparison, a real TUI joining through a proxy,
the live lifecycle and resume/fork checks). If everything passes, the version is admitted without a code change,
a rebuild or a daemon restart, and already-open refused sessions join. If the protocol differs, nothing is admitted
and the owner is notified once. If a live check fails (Superset closed, flake), it is retried on a later run.
A launchd job runs it when Codex's install changes and every 3 hours.

## Success examples
<!-- append-only: never edit or delete an example's text. Add new ones at the end with "(added <date>: why)".
     Superseding needs the owner's decision: append "(superseded by #N, <date>: <owner's reason>)" to the
     old one and add #N with "(replaces #M, <date>)". -->
1. Given an isolated state directory and the real installed Codex 0.164.0 (forced as the candidate, baseline 0.163.0), when the watcher runs once, then it runs the real comparison, the steady-TUI join check against the owner's daemon, and both live checks; all pass; `codex-admitted.json` lists 0.164.0 with its evidence; the status says admitted; the surface snapshot is saved; and an "admitted" notification is recorded. Check: `node scripts/watch-e2e.mjs`.
2. Given a running proxy whose state allowlist does not list 0.165.0, when a 0.165.0 thread binds, it is refused UNTESTED_VERSION; when 0.165.0 is then added to the allowlist, that same open tunnel joins without reconnecting, `hello.tested.codex` reports 0.165.0, and 0.165.1 is still refused. Check: `node --test --test-name-pattern='allowlist' test/codex-proxy.test.mjs`.
3. Given the real 0.154.0 binary forced as the candidate against baseline 0.164.0, when the watcher runs, then the comparison fails, nothing is admitted, the status says needs-owner with the differences, exactly one notification is sent, and a second run neither re-runs nor re-notifies. Check: `node scripts/watch-e2e.mjs --differs`.
4. Given a new version in Codex's install whose live check fails, when the watcher runs, then nothing is admitted and the status says retrying; the next run retries; a notification is sent only on the 3rd consecutive failure; a later passing run admits it. Unchanged installs make a run a no-op, and two runs never overlap. Check: `node --test test/codex-watch.test.mjs`.
5. Given the templates, when they are generated, then a `local.agent-link.codex-watch.plist` runs the watcher with WatchPaths on both Codex install directories, StartInterval 10800, the state directory, and a PATH that finds `superset` and the owner's `codex`; `plutil -lint` accepts it. Check: `node --test --test-name-pattern='watch' test/install.test.mjs`.
6. Given the change, when the full suite runs, then everything passes. Check: `npm test`.

## Constraints
- Admission is automatic only on the full evidence: a comparison difference never admits, and the comparison rules (owner decision 2026-10-24) are not loosened by the watcher.
- Do not restart the owner's launchd daemon or touch live TUIs attached to it. Installing the new launchd job is the owner's action (one command given at the finish).
- Checks during the build use isolated state under `.build/`. Codex's own session rollouts from live checks under `~/.codex/sessions/` are accepted (owner, 2026-10-24).
- Live model-turn checks are allowed (owner: quota is fine; Superset is usually open).

## Exclusions
- Grok auto-qualification (Codex only for now; Grok 1.0.67 remains refused).
- Starting a background Claude build when the comparison differs (notify only).
- Updating or pinning Codex itself; Loadout changes.

## Open assumptions
- What gates joining is the app-server's version (`thread.cliVersion`), so candidates are the versions behind `~/.codex/packages/app-server-daemon/current` and `~/.codex/packages/standalone/current`; the steady-TUI check runs only when the candidate is the running daemon's version.
- Auto-admission is per exact version (0.165.0, not 0.165.x); built-in 0.162.x–0.164.x stay as prefixes.
- macOS notifications via `osascript display notification` are visible enough; failures also land in `<state>/codex-watch.json` and its logs.
- A session re-admitted after an allowlist change joins with activity "unknown" until Codex's next status event.

## Working notes
- Gate: `src/admitted.ts` (built-in 0.162.x–0.164.x + exact releases in `<state>/codex-admitted.json`); `Codex` watches the file (watchFile, 2 s) and re-binds tunnels whose last real thread was refused UNTESTED_VERSION. `hello.tested.codex` = newest admitted.
- Watcher: `src/codex-watch.ts`; steps spawn the existing evidence scripts; `AGENT_LINK_QUALIFY` makes their isolated proxy/daemon admit the candidate. `compare-codex.mjs` reads saved surfaces (`AGENT_LINK_SURFACES`) when a baseline binary is gone (the daemon install keeps only two releases); exit 2 = could not read → retried, not "differs".
- Pre-existing flake fixed: owner-api subscription test assumed the resume event is the stream's last event; a released delivery attempt can follow it. It failed on the pre-change commit too (`suite-before-change`), alone and in the suite; now asserts a resume event arrives after the timeout.
