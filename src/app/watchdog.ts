/**
 * Watches the main Session and restores the work a model failure took from it.
 *
 * A model failure (a spent rate-limit budget, a provider outage) ends the main Session's turn with `error`. Two things
 * are then lost, and nothing restores them: the relay the failed turn carried was never read, and the evaluation whose
 * candidate card it carried was never judged — after the evaluation's own retries it is recorded `unavailable`, and the
 * request is gone. The host looks idle even though work is waiting, and the model service being back changes nothing.
 *
 * This watchdog restores both: it sends a lost relay again, and it re-queues the requests an outage dropped, once the
 * model answers again.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { HealthEntry } from '../infra/health.ts'
import type { Store } from './store.ts'
import type { RecoveryWindow } from './turn-outcomes.ts'

/** Conservative replay: only unresolved timeouts recorded during this observed error window. */
export function droppedRequests(store: Pick<Store, 'read' | 'threads' | 'triggers'>, window: RecoveryWindow): string[] {
  const since = new Date(window.failedAt).toISOString(), until = new Date(window.recoveredAt).toISOString()
  const dropped = new Set<string>()
  for (const decision of store.read.decisionsOfKinds(['unavailable'], 200)) {
    if (decision.at < since || decision.at > until || decision.dismissed || !decision.reason.some(reason => reason.code === 'timeout')) continue
    const thread = store.threads.get(decision.threadKey)
    if (!thread) continue
    for (const id of decision.triggerIds) {
      const current = store.triggers.disposition(id)
      if (current?.decisionId !== decision.id || current.requeued || current.fanout.length || !store.triggers.get(id) ||
        thread.pending.includes(id) || thread.evaluating?.triggerIds.includes(id)) continue
      dropped.add(id)
    }
  }
  return [...dropped]
}

/** What the watchdog needs from the host to notice the loss and to restore it. */
export interface WatchdogHost {
  /** DSH Cordis context, for the agent registry and the Session events. */
  readonly context: Context
  /** The main Session's id. */
  readonly masterId: string
  /** The `watchdog` health entry, which reports what the watchdog did. */
  readonly health: HealthEntry
  /** Queues a Trigger for a fresh evaluation, as a person's "evaluate again" does. */
  reevaluate(triggerId: string): boolean
  /** Sends a relay to the main Session again, under a request id of its own. */
  redeliver(requestId: string, text: string): Promise<void>
  /** The relays whose turn ended in failure, so the main Session never read them. */
  lostRelays(): { requestId: string; text: string }[]
  /** The Triggers whose evaluation was recorded unavailable while the model service was failing. */
  droppedRequests(window: RecoveryWindow): string[]
  /** Whether the model service did not answer the last time the main Session asked it. */
  failing(): boolean
  /** The currently observed transition from turn error to completion, if any. */
  recovery(): RecoveryWindow | undefined
  /** Whether the main Session is currently working. */
  busy(): boolean
  /** Forgets a relay the watchdog will not send again. */
  forget(requestId: string): void
}

/** How long the watchdog waits between checks. */
const INTERVAL_MS = 15_000

/**
 * Replays lost relays while idle (which can wake the Session), and scans timeouts only after a recovery.
 */
export class Watchdog {
  private timer?: ReturnType<typeof setInterval>
  private checking = false
  private scannedTurn?: number

  constructor(private readonly host: WatchdogHost) {}

  /** Starts the periodic check; call once at startup. */
  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => {
      void this.check().catch((error: unknown) => {
        this.host.health.set({ state: 'error', detail: `Watchdog check failed: ${String(error)}`, at: new Date().toISOString() })
      })
    }, INTERVAL_MS)
    this.timer.unref?.()
  }

  /** Stops the periodic check. */
  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
  }

  /** One check: restores what the model failure took from the main Session. */
  async check(): Promise<void> {
    if (this.checking || this.host.busy()) return
    this.checking = true
    try { await this.restore() } finally { this.checking = false }
  }

  private async restore(): Promise<void> {
    const relays = this.host.lostRelays()
    if (relays.length) {
      // A relay whose turn failed was never read; it is sent again, under its own request id, so it is delivered rather
      // than skipped as the one already delivered.
      for (const relay of relays) {
        await this.host.redeliver(relay.requestId, relay.text)
        this.host.forget(relay.requestId)
      }
      this.report(`The main Session's turn failed: ${relays.length} relay(s) sent again`)
      return
    }
    if (this.host.failing()) {
      this.report('The main Session’s last turn failed; waiting for a completed turn', 'error')
      return
    }
    const window = this.host.recovery()
    if (!window || this.scannedTurn === window.turn) {
      if (this.host.health.get()?.state === 'error') this.report('The main Session waits for work')
      return
    }
    let queued = 0
    for (const triggerId of new Set(this.host.droppedRequests(window))) if (this.host.reevaluate(triggerId)) queued += 1
    this.scannedTurn = window.turn
    this.report(`The main Session recovered; ${queued} timed-out request(s) queued for a fresh assessment`)
  }

  /** Reports what the watchdog did, so the panel shows the loss instead of silence. */
  private report(detail: string, state: 'ready' | 'error' = 'ready'): void {
    this.host.health.set({ state, detail, at: new Date().toISOString() })
  }
}
