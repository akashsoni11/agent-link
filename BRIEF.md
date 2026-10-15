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
