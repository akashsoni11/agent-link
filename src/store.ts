import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

export type Harness = 'claude' | 'pi' | 'codex' | 'grok' | 'service';
export type Endpoint = {
  id: string; native: string; harness: Harness; generation: number; name: string;
  cwd: string; joined: boolean; seen: number; binding: string;
};
export type Message = {
  id: string; conversation_id: string; in_reply_to: string | null;
  kind: 'notification' | 'request'; from_id: string; from_gen: number;
  to_id: string; to_gen: number; body: string; hop: number; created: number;
  expires_at: number; state: 'queued' | 'delivered' | 'failed' | 'unknown';
  reason: string | null; turn_id: string | null;
  request_state: 'open' | 'answered' | 'unanswered' | null;
};
export const uid = (prefix: string) => `${prefix}_${randomUUID()}`;

/** Only the daemon opens this database. Every acceptance and reply closure is atomic. */
export class Store {
  readonly db: DatabaseSync;
  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS endpoints (
        id TEXT PRIMARY KEY, native TEXT NOT NULL, harness TEXT NOT NULL,
        generation INTEGER NOT NULL, name TEXT NOT NULL, cwd TEXT NOT NULL,
        joined INTEGER NOT NULL, seen INTEGER NOT NULL, binding TEXT NOT NULL,
        UNIQUE(harness, native));
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, in_reply_to TEXT,
        kind TEXT NOT NULL, from_id TEXT NOT NULL, from_gen INTEGER NOT NULL,
        to_id TEXT NOT NULL, to_gen INTEGER NOT NULL, body TEXT NOT NULL,
        hop INTEGER NOT NULL, created INTEGER NOT NULL, expires_at INTEGER NOT NULL,
        state TEXT NOT NULL, reason TEXT, turn_id TEXT, request_state TEXT);
      CREATE INDEX IF NOT EXISTS queue ON messages(state, created);
      CREATE TABLE IF NOT EXISTS invocations (
        caller TEXT NOT NULL, key TEXT NOT NULL, result TEXT NOT NULL,
        PRIMARY KEY(caller,key));
      CREATE TABLE IF NOT EXISTS attempts (
        id TEXT PRIMARY KEY, message_id TEXT NOT NULL, started INTEGER NOT NULL,
        outcome TEXT NOT NULL, native_turn TEXT);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS notices (
        id TEXT PRIMARY KEY, message_id TEXT NOT NULL, reason TEXT NOT NULL,
        sent INTEGER NOT NULL DEFAULT 0, UNIQUE(message_id,reason));
    `);
    // A pending attempt is not proof of a safe-to-retry queue entry.
    this.db.exec(`UPDATE messages SET state='unknown', reason='daemon restarted during submission'
      WHERE id IN (SELECT message_id FROM attempts WHERE outcome='pending');
      UPDATE attempts SET outcome='unknown' WHERE outcome='pending';`);
    for (const m of this.messages().filter(m => m.state === 'unknown')) this.notice(m, 'submission unknown after restart; not retried');
  }
  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const value = work(); this.db.exec('COMMIT'); return value; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  close() { this.db.close(); }
  endpoints(): Endpoint[] {
    return (this.db.prepare('SELECT * FROM endpoints').all() as any[])
      .map(e => ({ ...e, joined: Boolean(e.joined) }));
  }
  endpoint(id: string): Endpoint {
    const e = this.endpoints().find(e => e.id === id);
    if (!e) throw new Error('unknown endpoint');
    return e;
  }
  join(input: Omit<Endpoint, 'id' | 'generation' | 'joined'>): Endpoint {
    const old = this.endpoints().find(e => e.harness === input.harness && e.native === input.native);
    const nativePeer = input.harness === 'claude' || input.harness === 'pi';
    const generation = old ? old.generation + (old.binding !== input.binding || (!old.joined && !nativePeer) ? 1 : 0) : 1;
    const row = { ...input, id: old?.id ?? uid('ep'), generation, joined: true };
    this.db.prepare(`INSERT INTO endpoints VALUES (?,?,?,?,?,?,?,?,?)
      ON CONFLICT(harness,native) DO UPDATE SET generation=excluded.generation,
      name=excluded.name,cwd=excluded.cwd,joined=1,seen=excluded.seen,binding=excluded.binding`)
      .run(row.id, row.native, row.harness, generation, row.name, row.cwd, 1, row.seen, row.binding);
    return row;
  }
  leave(id: string) { this.db.prepare('UPDATE endpoints SET joined=0 WHERE id=?').run(id); }
  resolve(value: string): Endpoint {
    const peers = this.endpoints().filter(e => e.joined);
    let hits = peers.filter(e => e.id === value);
    if (!hits.length) hits = peers.filter(e => e.name === value || e.native === value);
    if (hits.length !== 1) throw new Error(hits.length ?
      `ambiguous target: ${hits.map(e => `${e.name} (${e.id})`).join(', ')}` : `no joined target: ${value}`);
    return hits[0];
  }
  message(id: string): Message {
    const m = this.db.prepare('SELECT * FROM messages WHERE id=?').get(id) as Message | undefined;
    if (!m) throw new Error('unknown message');
    return m;
  }
  messages(): Message[] { return this.db.prepare('SELECT * FROM messages ORDER BY created,rowid').all() as Message[]; }
  insert(m: Message) {
    this.db.prepare('INSERT INTO messages VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(
      m.id, m.conversation_id, m.in_reply_to, m.kind, m.from_id, m.from_gen,
      m.to_id, m.to_gen, m.body, m.hop, m.created, m.expires_at, m.state,
      m.reason, m.turn_id, m.request_state
    );
  }
  patch(id: string, changes: Partial<Pick<Message, 'state' | 'reason' | 'turn_id' | 'request_state'>>) {
    for (const [key, value] of Object.entries(changes)) {
      if (!['state', 'reason', 'turn_id', 'request_state'].includes(key)) throw new Error('invalid message patch');
      this.db.prepare(`UPDATE messages SET ${key}=? WHERE id=?`).run(value ?? null, id);
    }
  }
  result(caller: string, key: string): any | undefined {
    const row = this.db.prepare('SELECT result FROM invocations WHERE caller=? AND key=?').get(caller, key);
    return row ? JSON.parse(row.result as string) : undefined;
  }
  record(caller: string, key: string, result: unknown) {
    this.db.prepare('INSERT INTO invocations VALUES (?,?,?)').run(caller, key, JSON.stringify(result));
  }
  beginAttempt(message: Message): string {
    return this.transaction(() => {
      const id = uid('attempt');
      this.db.prepare('INSERT INTO attempts VALUES (?,?,?,?,NULL)').run(id, message.id, Date.now(), 'pending');
      this.patch(message.id, { state: 'unknown', reason: 'native submission pending' });
      return id;
    });
  }
  endAttempt(id: string, outcome: string, turn: string | null = null) {
    this.db.prepare('UPDATE attempts SET outcome=?,native_turn=? WHERE id=?').run(outcome, turn, id);
  }
  notice(message: Message, reason: string) {
    this.db.prepare('INSERT OR IGNORE INTO notices(id,message_id,reason) VALUES (?,?,?)').run(uid('notice'), message.id, reason);
  }
  paused() { return this.db.prepare("SELECT value FROM settings WHERE key='paused'").get()?.value === 'true'; }
  pause(value: boolean) {
    this.db.prepare("INSERT INTO settings VALUES('paused',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
      .run(String(value));
  }
}
