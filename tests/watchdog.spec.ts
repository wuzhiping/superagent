import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SessionSeq, type SessionEvent } from '@deepseek-ai/dsh-session'
import { expect, it, vi } from 'vitest'
import { TurnOutcomes } from '../src/app/turn-outcomes.ts'
import { Watchdog, droppedRequests as candidates, type WatchdogHost } from '../src/app/watchdog.ts'
import { Store } from '../src/app/store.ts'
import { HealthBoard } from '../src/infra/health.ts'
import type { Decision, TriggerDisposition } from '../src/core/index.ts'

const epoch = Date.parse('2026-09-21T08:00:00Z')
const event = (type: string, seq: number, data: unknown): SessionEvent => ({
  type, seq: SessionSeq(seq), time: epoch + seq * 1000, data,
}) as SessionEvent
const turnStart = (seq: number, turn: number) => event('turn/start', seq, { turn })
const turnEnd = (seq: number, turn: number, reason: unknown) => event('turn/end', seq, { turn, reason })
const spoke = (seq: number, turn: number) => event('assistant/message', seq, { turn, step: 1, message: { content: [] } })

it('marks a message lost when the turn that carried it failed without producing output', () => {
  const turns = new TurnOutcomes()
  turns.observe(turnStart(1, 7))
  turns.claimed('dsh-superagent:relay-1', 7)
  expect(turns.lost('dsh-superagent:relay-1')).toBe(false)
  turns.observe(turnEnd(2, 7, { kind: 'error', error: { code: 'RATE_LIMIT', message: 'Too many requests' } }))
  expect(turns.lost('dsh-superagent:relay-1')).toBe(true)
  expect(turns.turn(7)).toMatchObject({ outcome: 'error', spoke: false, failure: { code: 'RATE_LIMIT' } })
})

it('keeps a message that the model read before the turn failed', () => {
  const turns = new TurnOutcomes()
  turns.observe(turnStart(1, 3))
  turns.claimed('dsh-superagent:relay-2', 3)
  turns.observe(spoke(2, 3))
  turns.observe(turnEnd(3, 3, { kind: 'error', error: { code: 'SERVER', message: 'boom' } }))
  expect(turns.lost('dsh-superagent:relay-2')).toBe(false)
})

it('keeps a message of a turn that ended well', () => {
  const turns = new TurnOutcomes()
  turns.observe(turnStart(1, 1))
  turns.claimed('dsh-superagent:relay-3', 1)
  turns.observe(turnEnd(2, 1, { kind: 'completed' }))
  expect(turns.lost('dsh-superagent:relay-3')).toBe(false)
  expect(turns.turn(1)).toMatchObject({ outcome: 'completed' })
})

it('does not lose a message no turn claimed', () => {
  const turns = new TurnOutcomes()
  expect(turns.lost('dsh-superagent:relay-4')).toBe(false)
})

/** A watchdog host whose answers the test sets. */
interface FakeHost extends WatchdogHost {
  lost: { requestId: string; text: string }[]
  redelivered: string[]
  requeued: string[]
  working: boolean
  answered: boolean
  outage: boolean
}

function host (overrides: Partial<WatchdogHost> = {}): FakeHost {
  const h = {
    context: {} as WatchdogHost['context'], masterId: 'master',
    health: { get: () => undefined, set: vi.fn(), release: vi.fn() },
    reevaluate: (triggerId: string) => { h.requeued.push(triggerId); return true },
    redeliver: async (requestId: string) => { h.redelivered.push(requestId) },
    lostRelays: () => h.lost,
    droppedRequests: (): string[] => [],
    failing: () => h.outage,
    recovery: () => h.answered && !h.outage ? { failedAt: epoch, recoveredAt: epoch + 1000, turn: 2 } : undefined,
    busy: () => h.working,
    forget: vi.fn(),
    lost: [] as { requestId: string; text: string }[], redelivered: [] as string[], requeued: [] as string[],
    working: false, answered: true, outage: false,
    ...overrides,
  } as unknown as FakeHost
  return h
}

it('sends a lost relay again when the main Session is idle', async () => {
  const watchdogHost = host()
  watchdogHost.lost.push({ requestId: 'report:1', text: 'a worker report' })
  const watchdog = new Watchdog(watchdogHost)
  await watchdog.check()
  expect(watchdogHost.redelivered).toEqual(['report:1'])
})

it('judges the requests an outage dropped again, once the model answers', async () => {
  const watchdogHost = host({ droppedRequests: () => ['trigger-1', 'trigger-2'] })
  const watchdog = new Watchdog(watchdogHost)
  await watchdog.check()
  expect(watchdogHost.requeued).toEqual(['trigger-1', 'trigger-2'])
})

it('waits for the model service instead of re-queuing while it is still failing', async () => {
  const watchdogHost = host({ droppedRequests: () => ['trigger-1'] })
  watchdogHost.answered = false
  watchdogHost.outage = true
  const watchdog = new Watchdog(watchdogHost)
  await watchdog.check()
  expect(watchdogHost.requeued).toEqual([])
})

it('judges a request the outage dropped again, and does not judge it twice', async () => {
  const watchdogHost = host({ droppedRequests: () => ['trigger-1'] })
  const watchdog = new Watchdog(watchdogHost)
  await watchdog.check()
  await watchdog.check()
  expect(watchdogHost.requeued).toEqual(['trigger-1'])
})

it('leaves the main Session alone while it is working', async () => {
  const watchdogHost = host({ droppedRequests: () => ['trigger-1'] })
  watchdogHost.working = true
  const watchdog = new Watchdog(watchdogHost)
  await watchdog.check()
  expect(watchdogHost.requeued).toEqual([])
  expect(watchdogHost.redelivered).toEqual([])
})

it.each([
  { sequence: ['completed', 'error'], scans: 0 },
  { sequence: ['error', 'completed'], scans: 1 },
])('scans dropped requests only after a real failure-to-success edge: $sequence', async ({ sequence, scans }) => {
  const turns = new TurnOutcomes()
  const droppedRequests = vi.fn(() => ['trigger-1'])
  const watchdogHost = host({ droppedRequests, failing: () => turns.failing(), recovery: () => turns.recovery() })
  const watchdog = new Watchdog(watchdogHost)
  for (const [index, kind] of sequence.entries()) {
    turns.observe(turnStart(index * 2 + 1, index + 1))
    turns.observe(turnEnd(index * 2 + 2, index + 1, { kind }))
    await watchdog.check()
  }
  await watchdog.check()
  expect(droppedRequests).toHaveBeenCalledTimes(scans)
  expect(watchdogHost.requeued).toHaveLength(scans)
  if (scans) expect(droppedRequests).toHaveBeenCalledWith({ failedAt: epoch + 2000, recoveredAt: epoch + 4000, turn: 2 })
})

it('does not parallelize a replay, even when the first delivery fails', async () => {
  const delivery = Promise.withResolvers<void>()
  const redeliver = vi.fn(() => delivery.promise)
  const h = host({ redeliver })
  h.lost.push({ requestId: 'report:1', text: 'report' })
  const watchdog = new Watchdog(h)
  const pending = watchdog.check()
  await watchdog.check()
  expect(redeliver).toHaveBeenCalledTimes(1)
  const failed = expect(pending).rejects.toThrow('delivery failed')
  delivery.reject(new Error('delivery failed'))
  await failed
  expect(h.forget).not.toHaveBeenCalled()
  redeliver.mockResolvedValueOnce(undefined)
  await watchdog.check()
  expect(h.forget).toHaveBeenCalledWith('report:1')
})

it('clears watchdog health after an abort-only sequence without scanning timeouts', async () => {
  const turns = new TurnOutcomes()
  const health = new HealthBoard().claim('watchdog')
  const droppedRequests = vi.fn(() => ['trigger-1'])
  const watchdog = new Watchdog(host({ health, droppedRequests, failing: () => turns.failing(), recovery: () => turns.recovery() }))
  turns.observe(turnEnd(1, 1, { kind: 'aborted' }))
  await watchdog.check()
  expect(health.get()?.state).toBe('error')
  turns.observe(turnEnd(2, 2, { kind: 'completed' }))
  await watchdog.check()
  expect(health.get()?.state).toBe('ready')
  expect(droppedRequests).not.toHaveBeenCalled()
})

it('only selects current, unresolved timeouts within the recovery window', () => {
  const directory = mkdtempSync(join(tmpdir(), 'superagent-watchdog-'))
  const store = new Store(join(directory, 'watchdog.sqlite'))
  const at = new Date(epoch + 500).toISOString()
  const ref = { source: 'kaneo', id: '1' }, threadKey = 'kaneo:1'
  const seed = (id: string, decision: Partial<Decision> = {}, disposition: Partial<TriggerDisposition> = {}) => {
    if (id !== 'missing') store.triggers.save({ id, source: ref.source, threads: [ref], actor: ref, at, human: true, text: id, meta: {} })
    store.decisions.save({ id, evalId: id, threadKey, triggerIds: [id], policyVersion: '1', at, kind: 'unavailable',
      reason: [{ code: 'timeout' }], strength: 'explicit', ...decision })
    store.triggers.saveDisposition(id, { fanout: [], at, decisionId: id, ...disposition })
  }
  try {
    store.threads.save({ key: threadKey, ref, createdAt: at, subscriptions: [], correlated: [], pending: ['pending'], meta: {} })
    seed('candidate')
    seed('historic', { at: new Date(epoch - 1).toISOString() })
    seed('late', { at: new Date(epoch + 1001).toISOString() })
    seed('dismissed', { dismissed: true })
    seed('policy', { reason: [{ code: 'policyChanged' }] })
    seed('superseded', {}, { decisionId: 'newer' })
    seed('requeued', {}, { requeued: true })
    seed('fanout', {}, { fanout: ['ticket'] })
    seed('missing')
    seed('pending')
    expect(candidates(store, { failedAt: epoch, recoveredAt: epoch + 1000, turn: 2 })).toEqual(['candidate'])
  } finally { store.close(); rmSync(directory, { recursive: true, force: true }) }
})
