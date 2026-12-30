import type { DatabaseSync } from 'node:sqlite'

type State = 'waiting' | 'reserved' | 'held' | 'manual' | 'exhausted'
type Row = { seq: number; due: number; state: State; id: string; reason: string | null; maxAttempts: number; baseDelayMs: number; maxDelayMs: number }
export type RelayIdentity = readonly [sessionId: string, producerRequestId: string]
type Policy = Pick<Row, 'maxAttempts' | 'baseDelayMs' | 'maxDelayMs'>

function integer(value: number, minimum: number): number {
  if (!Number.isSafeInteger(value) || value < minimum) throw new RangeError('Invalid relay budget value')
  return value
}

/** Opt-in storage only: no timers, dispatch, or migration of legacy relay IDs. The caller owns the SQLite connection. */
export function relayBudget(db: DatabaseSync, [session, producer]: RelayIdentity) {
  if (!session || !producer) throw new TypeError('Relay budget requires a session and producer request ID')
  const identity = [session, producer] as const
  const attemptId = (seq: number) => `relay-budget:${JSON.stringify([...identity, seq])}`
  db.exec(`CREATE TABLE IF NOT EXISTS relay_budget (
    session TEXT NOT NULL, producer TEXT NOT NULL, seq INTEGER NOT NULL, due INTEGER NOT NULL,
    state TEXT NOT NULL, id TEXT NOT NULL, reason TEXT, maxAttempts INTEGER NOT NULL,
    baseDelayMs INTEGER NOT NULL, maxDelayMs INTEGER NOT NULL, PRIMARY KEY (session, producer)
  ) STRICT`)
  const fields = 'seq, due, state, id, reason, maxAttempts, baseDelayMs, maxDelayMs'
  const get = () => db.prepare(`SELECT ${fields} FROM relay_budget WHERE session=? AND producer=?`).get(...identity) as Row | undefined
  const finish = (id: string, state: 'held' | 'manual', reason: string | null = null) => db.prepare(`UPDATE relay_budget
    SET state=?, reason=? WHERE session=? AND producer=? AND id=? AND state='reserved'`).run(state, reason, ...identity, id)
  return {
    get,
    /** The caller must already have reliable evidence that retrying the original delivery is safe. `due` is an epoch time in ms. */
    schedule(due: number, { maxAttempts, baseDelayMs, maxDelayMs }: Policy) {
      integer(due, 0); integer(maxAttempts, 1); integer(baseDelayMs, 1); integer(maxDelayMs, baseDelayMs)
      db.prepare(`INSERT INTO relay_budget (session, producer, seq, due, state, id, maxAttempts, baseDelayMs, maxDelayMs)
        VALUES (?, ?, 1, ?, 'waiting', ?, ?, ?, ?) ON CONFLICT(session, producer) DO NOTHING`)
        .run(...identity, due, attemptId(1), maxAttempts, baseDelayMs, maxDelayMs)
    },
    reserve(now: number) {
      return db.prepare(`UPDATE relay_budget SET state='reserved' WHERE session=? AND producer=? AND state='waiting' AND due<=?
        RETURNING ${fields}`).get(...identity, integer(now, 0)) as Row | undefined
    },
    confirm: (id: string) => finish(id, 'held'),
    /** Call only with external evidence that this specific held attempt is safe to retry. A failed turn is not evidence by itself. */
    safeFailure(id: string, now: number) {
      integer(now, 0)
      const row = get()
      if (!row || row.id !== id || row.state !== 'held') return
      if (row.seq >= row.maxAttempts) {
        db.prepare(`UPDATE relay_budget SET state='exhausted', reason='limit' WHERE session=? AND producer=? AND id=? AND state='held'`)
          .run(...identity, id)
      } else {
        const next = row.seq + 1
        const due = integer(now + Math.min(row.maxDelayMs, row.baseDelayMs * 2 ** row.seq), 0)
        db.prepare(`UPDATE relay_budget SET seq=?, due=?, id=?, state='waiting' WHERE session=? AND producer=? AND id=? AND state='held'`)
          .run(next, due, attemptId(next), ...identity, id)
      }
    },
    /** Only reconcile abandoned reservations, never a reservation whose dispatcher might still be running. */
    async reconcile(holds: (id: string) => Promise<boolean>) {
      const row = get()
      if (row?.state !== 'reserved') return
      let held: boolean
      try { held = await holds(row.id) } catch { finish(row.id, 'manual', 'history unreadable'); return }
      if (held) finish(row.id, 'held')
      else finish(row.id, 'manual', 'dispatch uncertain')
    },
  }
}
