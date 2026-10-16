# Brief: Versioned owner socket API
**Started**: 2026-10-15 · **Owner's words**: "The app stays a client of a versioned socket API, and the daemon keeps every rule." "Proposed order: section 1, then subscribe, then resolve, then owner send once you've answered the frame question."

## Goal
Expose versioned read-only inspection, cursor-based mailbox changes, bounded live events, and explicit audited owner resolution over the existing private socket. Preserve native delivery rules and compatibility with current clients. Owner composition is deferred until the owner decides its frame policy.

## Success examples
<!-- append-only: never edit or delete an example. -->
1. Given a running daemon, when a client calls hello, endpoints (including left), candidates, messages and an invalid method, then it gets capabilities, retained identities/native activity/diagnostics, cursor-paged changes and a structured error. Check: `node --test --test-name-pattern='inspection' test/owner-api.test.mjs`.
2. Given an existing mailbox database, when messages are created or changed and the daemon restarts, then after_seq/limit/conversation return every changed row without losing pagination or earlier data. Check: `node --test --test-name-pattern='cursor' test/owner-api.test.mjs`.
3. Given a subscriber, when endpoints, messages, attempts, notices or pause change, then ordered JSON-line events arrive; replay gaps and slow consumers receive resync and disconnect without unbounded buffering. Check: `node --test --test-name-pattern='subscription' test/owner-api.test.mjs`.
4. Given unknown or failed messages, when the owner resolves done/drop/resend, then final resolved is distinct from delivered, drop notifies the sender, resend requires duplicate confirmation and carries provenance, and actions are durable/audited; invalid or in-flight actions cannot change delivery. Check: `node --test --test-name-pattern='resolution' test/owner-api.test.mjs`.
5. Given native discovery refusals and live/left endpoints, when inspection runs, then diagnostics explain non-admission without joining candidates or inferring working state from seen. Check: `node --test --test-name-pattern='diagnostics' test/owner-api.test.mjs`.

## Constraints
- Private versioned socket only; daemon owns rules. No direct SQL API, automatic retry, typing, TUI wrapping, permission or consent changes.
- Stay in this repository. No paid/live model calls, external messages, user configuration writes, deployment or push.
- Backward-compatible SQLite migration and existing CLI/MCP usage. Bounded subscription buffering; persistent cursor ordering.

## Exclusions
- owner.send (frame decision pending); v2/v3 scoped pause, adjustable limits and send permissions; app UI.

## Open assumptions
- Resolve is permitted for unknown and failed only, never native submissions still in flight. Resending is a new notification/request, not a replayed reply closure.
- Codex native peer PID is reported only when verifiably available on the current runtime; otherwise null, never guessed.

## Working notes
- Architectural build lane. First slice: hello/structured errors and durable changes; then native diagnostics, subscription and resolution.
- Tests target the real Unix socket and durable storage boundaries, plus native discovery fixtures for refusal reasons. Existing tests do not cover these new contracts; no test-only production API will be introduced.
- Delivered additive atomic SQLite migration, trigger-backed durable event sequencing, ~1 MiB cursor pages, 10,000-event replay, bounded socket streaming, native activity/PIDs and current refusal diagnostics. Owner resolution blocks pending submissions, preserves exact endpoint generations and budgets, and exposes its atomic audit through trace.
- Codex PID uses macOS lsof kernel socket-pair linkage because Node exposes no LOCAL_PEERPID. A public proxy fixture caught a wrong assumption about the accepted socket's lsof name; fixed by matching the connecting end to the accepted kernel address. The recorded failed diagnostic run is retained; the repaired native diagnostics and broad suite pass.
- Candidate since is continuous-observation time in this daemon run, not durable history. Missing leaders cannot prove sandbox cause; SANDBOX_PROFILE requires explicit native refusal. Direct-upstream Codex sessions remain unobservable to the proxy. These evidence limits are documented rather than guessed.
- All five example checks, 23 local tests, original offline demo, and new `npm run demo:owner` pass in the logged final run. No paid/live harness calls, external messaging, persistent config changes or push. Existing tests' temporary directories were redirected inside `.build/t`.
- Protocol/client guide is `docs/owner-api.md`; CLI covers inspection, subscriptions and explicit resolution. Owner must deliberately restart an already-running daemon to load this build. Original live-matrix evidence belongs to the archived messaging brief, not this extension.
- One delivery review passed on committed code `b244e76`. After review, removed only this build's accidentally committed compiler-cache artifacts and ignored `.build/t`; no production or test code changed afterward.

## Finish
**Status**: works
**Run**: `npm run demo:owner`

### Examples
| # | Example (short) | Result | Evidence |
|---|---|---|---|
| 1 | Version discovery, retained identities, inspection and structured errors | pass | `ex1` |
| 2 | Legacy migration, cursor pagination/filtering/changes and restart | pass | `ex2` |
| 3 | Ordered live/replayed events, >10-second lifetime, slow/gapped resync and disconnect | pass | `ex3` |
| 4 | In-flight refusal, durable audited done/drop/resend, provenance, stale generations and budgets | pass | `ex4` |
| 5 | Native refusal diagnostics without admission; native activity rather than seen inference | pass | `ex5`, plus native Codex/Grok protocol cases in `tests` |

### Checks
Final source passed all five example checks and the full 23-test suite. The report below is verbatim, captured before artifact-only finish-report/whitespace audits (their receipts are also logged). The `pid-diagnostic` entry is a raw socket/lsof debugging probe, not a feature assertion; PID correctness is asserted by the repaired native proxy test in `native-diagnostics` and the final broad suite. Its earlier failed assertion remains in the log.

| Check | Result | Exit | Last run (UTC) | Secs | Runs | Command |
|---|---|---|---|---|---|---|
| build | pass | 0 | 2026-10-15T15:59:33Z | 1 | 4 | `npm run build` |
| ex1 | pass | 0 | 2026-10-15T15:59:34Z | 0 | 2 | `node --test --test-name-pattern=inspection test/owner-api.test.mjs` |
| ex2 | pass | 0 | 2026-10-15T15:59:34Z | 0 | 2 | `node --test --test-name-pattern=cursor test/owner-api.test.mjs` |
| ex5 | pass | 0 | 2026-10-15T15:59:46Z | 0 | 2 | `node --test --test-name-pattern=diagnostics test/owner-api.test.mjs` |
| ex3 | pass | 0 | 2026-10-15T15:59:34Z | 11 | 2 | `node --test --test-name-pattern=subscription test/owner-api.test.mjs` |
| ex4 | pass | 0 | 2026-10-15T15:59:46Z | 0 | 2 | `node --test --test-name-pattern=resolution test/owner-api.test.mjs` |
| tests | pass | 0 | 2026-10-15T15:59:46Z | 11 | 2 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t npm test` |
| native-diagnostics | pass | 0 | 2026-10-15T15:53:31Z | 4 | 2 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t node --test test/codex-proxy.test.mjs test/grok.test.mjs` |
| pid-diagnostic | pass | 0 | 2026-10-15T15:53:10Z | 1 | 1 | `node --input-type=module -e import\{createServer\,connect\}from\"node:net\"\;import\{execFileSync\}from\"node:child_process\"\;import\{peerPid\}from\"./dist/peer-pid.js\"\;import\{rm\}from\"node:fs/promises\"\;const\ path=process.cwd\(\)+\"/.build/runtime/pid-probe.sock\"\;const\ s=createServer\(async\ c=\>\{console.log\(\"fd\"\,c._handle.fd\)\;console.log\(execFileSync\(\"lsof\"\,\[\"-U\"\,\"-n\"\,\"-P\"\,\"-a\"\,\"-p\"\,String\(process.pid\)\,\"-d\"\,String\(c._handle.fd\)\,\"-F\"\,\"pfdn\"\]\,\{encoding:\"utf8\"\}\)\)\;console.log\(execFileSync\(\"lsof\"\,\[\"-U\"\,\"-n\"\,\"-P\"\,\"-a\"\,\"-p\"\,String\(process.pid\)\,\"-F\"\,\"pfdn\"\]\,\{encoding:\"utf8\"\}\)\)\;console.log\(\"pid\"\,await\ peerPid\(c\)\)\;c.destroy\(\)\;s.close\(\)\;\}\)\;s.listen\(path\,\(\)=\>connect\(path\).on\(\"error\"\,console.error\)\)\;await\ new\ Promise\(r=\>s.on\(\"close\"\,r\)\)\;await\ rm\(path\,\{force:true\}\)\;` |
| demo-owner | pass | 0 | 2026-10-15T15:59:57Z | 1 | 1 | `npm run demo:owner` |
| demo | pass | 0 | 2026-10-15T15:59:58Z | 1 | 1 | `env TMPDIR=/Users/tanujsharma/Projects/agent-link/.build/t npm run demo` |
| whitespace | pass | 0 | 2026-10-15T16:03:41Z | 0 | 3 | `git diff --check` |
| syntax | pass | 0 | 2026-10-15T16:00:35Z | 1 | 1 | `bash -c node\ --check\ scripts/demo-owner.mjs\ \&\&\ node\ --check\ test/owner-api.test.mjs` |

Source: .build/checks.log since d277c1d — 13 check name(s) ran, 0 listed but not run.

### Example changes since the brief
None. All five success examples are unchanged; only working notes were extended.

### Limitations
- `owner.send` remains explicitly deferred pending the owner's frame-policy decision. Recommendation: “from the owner, via agent-link”, retaining “not consent”. Scoped pause/config writes/send permissions remain excluded.
- Codex PID lookup is best-effort macOS kernel socket-pair matching through lsof, not LOCAL_PEERPID; unavailable/ambiguous lookups and other platforms yield null. Native activity remains unknown without native evidence. Legacy departed endpoints cannot recover an unrecorded historical departure time.
- Candidates are bounded current-run diagnostic observations, not durable history. Direct-upstream Codex sessions cannot be enumerated through this proxy. Missing Grok leaders cannot prove a sandbox cause; SANDBOX_PROFILE requires an explicit native refusal.
- No new paid/live model matrix was run. Local real-socket/storage, process-topology/native protocol fixtures, crash tests and CLI checks pass; prior real-harness evidence is archived separately. Existing daemons must be deliberately restarted by the owner to load these methods.
- A completely non-reading subscriber cannot be guaranteed to receive its resync before forced disconnect. Replay is finite (10,000 events); app clients must implement the documented snapshot/resync procedure.

### Review
Review: PASS (codex, base d277c1d; .build/review.md)

One review ran against committed implementation `b244e76`, with no blocking findings or limitations. Only generated-cache cleanup/ignore rules and delivery records followed; production and test code are unchanged. No second review was run.
