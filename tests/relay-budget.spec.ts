import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { relayBudget, type RelayIdentity } from '../src/app/relay-budget.ts'

const relay: RelayIdentity = ['session', 'synthetic#1']
const attemptId = (seq: number) => `relay-budget:${JSON.stringify([...relay, seq])}`
const policy = { maxAttempts: 2, baseDelayMs: 100, maxDelayMs: 500 }
const ledger = (db: DatabaseSync, identity = relay) => relayBudget(db, identity)

let directory: string
let db: DatabaseSync
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'orchestrator-relay-budget-'))
  db = new DatabaseSync(join(directory, 'budget.sqlite'))
})
afterEach(() => { db.close(); rmSync(directory, { recursive: true, force: true }) })
function restart(identity: RelayIdentity = relay) {
  db.close()
  db = new DatabaseSync(join(directory, 'budget.sqlite'))
  return ledger(db, identity)
}

it('does not create work on empty startup and persists the deadline before reservation', async () => {
  const holds = vi.fn(async () => false)
  const first = ledger(db)
  await first.reconcile(holds)
  expect(first.reserve(100)).toBeUndefined()
  expect(holds).not.toHaveBeenCalled()
  first.schedule(100, policy)
  const resumed = restart()
  resumed.schedule(0, { maxAttempts: 5, baseDelayMs: 1, maxDelayMs: 2 })
  expect(resumed.reserve(99)).toBeUndefined()
  expect(resumed.reserve(100)).toMatchObject({ seq: 1, due: 100, id: attemptId(1), ...policy })
  expect(resumed.reserve(100)).toBeUndefined()
})

it.each(['before dispatch', 'accepted without history', 'accepted with history', 'history read failed'] as const)(
  'does not send again when interrupted after reservation: %s', async fault => {
    const first = ledger(db)
    first.schedule(0, policy)
    const row = first.reserve(0)!
    const send = vi.fn((_id: string) => {})
    if (fault !== 'before dispatch' && fault !== 'history read failed') send(row.id)
    const resumed = restart()
    await resumed.reconcile(async id => {
      expect(id).toBe(row.id)
      if (fault === 'history read failed') throw new Error('history read failed')
      return fault === 'accepted with history'
    })
    const reason = fault === 'history read failed' ? 'history unreadable' : fault === 'accepted with history' ? null : 'dispatch uncertain'
    expect(resumed.get()).toMatchObject({ id: row.id, seq: 1, state: reason === null ? 'held' : 'manual', reason })
    const again = resumed.reserve(1000)
    if (again) send(again.id)
    expect(send).toHaveBeenCalledTimes(fault.startsWith('accepted') ? 1 : 0)
  },
)

it('shares the budget across confirmed failures, ignores stale evidence, and preserves exhaustion on restart', () => {
  const first = ledger(db)
  first.schedule(0, policy)
  const one = first.reserve(0)!
  first.confirm(one.id)
  first.safeFailure(one.id, 10)
  const resumed = restart()
  expect(resumed.reserve(209)).toBeUndefined()
  const two = resumed.reserve(210)!
  expect(two).toMatchObject({ id: attemptId(2), seq: 2 })
  resumed.confirm(one.id)
  resumed.safeFailure(one.id, 210)
  expect(resumed.get()?.state).toBe('reserved')
  resumed.confirm(two.id)
  resumed.safeFailure(two.id, 220)
  const terminal = restart()
  terminal.schedule(0, { ...policy, maxAttempts: 3 })
  expect(terminal.reserve(9999)).toBeUndefined()
  expect(terminal.get()).toMatchObject({ seq: 2, state: 'exhausted', reason: 'limit' })
  expect(ledger(db, ['other session', relay[1]]).get()).toBeUndefined()
  expect(ledger(db, [relay[0], 'synthetic']).get()).toBeUndefined()
})

it('rejects invalid scheduling inputs and caps backoff without shortening stored deadlines', () => {
  const first = ledger(db)
  expect(() => first.schedule(0, { ...policy, maxAttempts: 0 })).toThrow(RangeError)
  expect(() => first.schedule(-1, policy)).toThrow(RangeError)
  expect(first.get()).toBeUndefined()
  first.schedule(0, { ...policy, maxDelayMs: 120 })
  const one = first.reserve(0)!
  first.confirm(one.id)
  first.safeFailure(one.id, 5)
  const resumed = restart()
  expect(resumed.reserve(124)).toBeUndefined()
  expect(resumed.reserve(125)?.seq).toBe(2)
})

it('grants the same reservation to only one SQLite connection', () => {
  const first = ledger(db)
  first.schedule(10, policy)
  const peer = new DatabaseSync(join(directory, 'budget.sqlite'))
  try {
    expect(ledger(peer).reserve(10)?.id).toBe(attemptId(1))
    expect(first.reserve(10)).toBeUndefined()
  } finally { peer.close() }
})
