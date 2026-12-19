import { DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { App } from '@capacitor/app';
import { PluginListenerHandle } from '@capacitor/core';
import { errorMessage } from '../../shared/utils/errors';
import { SessionStore } from '../auth/session-store';
import { ExpenseService } from '../domain/expense.service';
import { APP_CONFIG } from '../config/app-config';
import { TripPositionRecord } from '../models/gps-position';
import { SyncOperation } from '../models/sync-operation';
import { Clock } from '../services/clock';
import { ConnectivityService } from '../services/connectivity.service';
import { NotificationCenter } from '../services/notification-center.service';
import { TripStore } from '../services/trip-store.service';
import { SyncQueueService } from './sync-queue.service';
import { SyncSendResult, SyncTransport } from './sync-transport';

export type SyncEngineState = 'idle' | 'syncing';

/**
 * Drains the sync queue through the `SyncTransport` when the device is online.
 * Triggers: connectivity restored, app resumed, periodic sweep, new work enqueued, manual retry.
 *
 * Ordering: operations are sent oldest-first; if one fails for a record, later operations
 * for the same record wait so the server never sees changes out of order. A trip step the server
 * refused is settled: the steps after it are sent too, and the server judges each one.
 * Shared positions follow the steps of their trip, and are forgotten once the server has answered.
 */
@Injectable({ providedIn: 'root' })
export class SyncEngine {
  private readonly queue = inject(SyncQueueService);
  private readonly transport = inject(SyncTransport);
  private readonly connectivity = inject(ConnectivityService);
  private readonly sessions = inject(SessionStore);
  private readonly clock = inject(Clock);
  private readonly config = inject(APP_CONFIG).sync;
  private readonly notifications = inject(NotificationCenter);
  private readonly trips = inject(TripStore);
  private readonly expenses = inject(ExpenseService);

  private running: Promise<void> | null = null;
  /** Work may have been added after the running pass took its list: one more pass follows. */
  private runAgain = false;
  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  private appStateListener: PluginListenerHandle | null = null;

  readonly state = signal<SyncEngineState>('idle');
  readonly lastCompletedAt = signal<string | null>(null);
  readonly transportKind = this.transport.kind;

  constructor() {
    // Reconnect → try to deliver pending work.
    effect(() => {
      const online = this.connectivity.online();
      const authenticated = this.sessions.isAuthenticated();
      if (online && authenticated) {
        untracked(() => void this.syncNow());
      }
    });
    // Something new was recorded → send it now, not at the next sweep.
    effect(() => {
      if (this.queue.unattemptedIds()) {
        untracked(() => void this.syncNow());
      }
    });
    inject(DestroyRef).onDestroy(() => void this.stop());
  }

  async start(): Promise<void> {
    this.sweepTimer ??= setInterval(() => void this.syncNow(), this.config.sweepIntervalMs);
    try {
      this.appStateListener ??= await App.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          void this.syncNow();
        }
      });
    } catch {
      // App plugin unavailable (tests / unsupported browser): periodic sweep still runs.
    }
  }

  async stop(): Promise<void> {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    await this.appStateListener?.remove();
    this.appStateListener = null;
  }

  /** Runs one pass. Concurrent calls share the same pass. */
  syncNow(options: { manual?: boolean } = {}): Promise<void> {
    if (!this.connectivity.online() || !this.sessions.isAuthenticated()) {
      return Promise.resolve();
    }
    if (this.running) {
      this.runAgain = true;
      return this.running;
    }
    this.running = this.drain(options.manual ?? false).finally(() => {
      this.running = null;
      if (this.runAgain) {
        this.runAgain = false;
        void this.syncNow();
      }
    });
    return this.running;
  }

  /** Manual retry of one operation (also used for "failed — retry" and exhausted retries). */
  async retry(operationId: string): Promise<void> {
    const op = this.queue.operations().find((candidate) => candidate.id === operationId);
    if (!op || op.status === 'synced') {
      return;
    }
    await this.queue.persist({ ...op, status: 'pending', nextAttemptAt: null, error: null, retryCount: op.status === 'rejected' ? op.retryCount : 0 });
    await this.syncNow({ manual: true });
  }

  async retryAll(): Promise<void> {
    for (const op of this.queue.operations()) {
      if (op.status === 'failed') {
        await this.queue.persist({ ...op, status: 'pending', nextAttemptAt: null, retryCount: 0 });
      }
    }
    await this.syncNow({ manual: true });
  }

  /**
   * The driver confirms their local version should be sent again despite the conflict.
   * The server remains responsible for deciding whether that override is allowed.
   */
  async keepLocalVersion(operationId: string): Promise<void> {
    const op = this.queue.operations().find((candidate) => candidate.id === operationId);
    if (op?.status === 'conflict') {
      await this.queue.persist({ ...op, status: 'pending', baseVersion: null, error: null, nextAttemptAt: null });
      await this.syncNow({ manual: true });
    }
  }

  /** The driver has read why the server refused something; the office's version is already shown. */
  async dismiss(operationId: string): Promise<void> {
    const op = this.queue.operations().find((candidate) => candidate.id === operationId);
    if (op?.status === 'conflict' || op?.status === 'rejected') {
      await this.queue.discard(operationId);
    }
  }

  private async drain(manual: boolean): Promise<void> {
    this.state.set('syncing');
    try {
      const blockedEntities = new Set<string>();
      let tripRefused = false;
      let expenseSettled = false;
      const driverId = this.sessions.session()?.driverId;
      const now = this.clock.now().getTime();
      const candidates = this.queue
        .operations()
        .filter((op) => op.status === 'pending' || (op.status === 'failed' && op.error?.retryable && op.nextAttemptAt !== null))
        // Dispatch follows the trip live; a receipt photo on a weak signal must not hold it up.
        .sort((a, b) => sendingOrder(a) - sendingOrder(b));

      for (const op of candidates) {
        const entityKey = `${op.entityType}:${op.entityId}`;
        // The server keeps a position only of a trip it knows to be on the road.
        const waitsForTrip =
          op.entityType === 'position' && blockedEntities.has(`trip:${(op.payload as TripPositionRecord).tripId}`);
        if (waitsForTrip || blockedEntities.has(entityKey)) {
          continue;
        }
        if (!manual && op.nextAttemptAt && Date.parse(op.nextAttemptAt) > now) {
          blockedEntities.add(entityKey);
          continue;
        }
        // Someone else may have signed in meanwhile: steps go out only under their own driver.
        if (!this.connectivity.online() || this.sessions.session()?.driverId !== driverId) {
          break;
        }
        const { status } = await this.sendOne(op);
        const refused = status === 'conflict' || status === 'rejected';
        expenseSettled ||= op.entityType === 'expense' && (refused || status === 'synced');
        if (refused && op.operationType === 'transition') {
          tripRefused = true;
        } else if (status !== 'synced') {
          // The office's proof of delivery comes with the trips.
          tripRefused ||= refused && op.entityType === 'delivery';
          blockedEntities.add(entityKey);
        }
      }
      if (tripRefused) {
        // The phone shows a step that did not happen: take the trip as dispatch has it.
        await this.trips.load({ force: true });
      }
      if (expenseSettled) {
        // As the office has it now; what was refused goes back to the driver's drafts.
        await this.expenses.load({ force: true }).catch(() => undefined);
      }
      this.lastCompletedAt.set(this.clock.nowIso());
      await this.queue.prune();
    } finally {
      this.state.set('idle');
    }
  }

  private async sendOne(op: SyncOperation): Promise<SyncOperation> {
    const attemptAt = this.clock.nowIso();
    const inProgress: SyncOperation = { ...op, status: 'inProgress', lastAttemptAt: attemptAt, updatedAt: attemptAt };
    if (!(await this.queue.update(inProgress))) {
      return op;
    }

    let result: SyncSendResult;
    try {
      result = await this.transport.send(inProgress);
    } catch (error) {
      result = { kind: 'retryable', code: 'NETWORK_ERROR', message: errorMessage(error) };
    }
    const next = this.applyResult(inProgress, result);
    if (op.entityType === 'position' && (next.status === 'synced' || next.status === 'rejected' || next.status === 'conflict')) {
      // Nothing for the driver to look at or decide, and the phone need not remember where they were.
      await this.queue.discard(op.id);
      return next;
    }
    const kept = await this.queue.update(next);

    if (kept && ((next.status === 'failed' && !next.error?.retryable) || next.status === 'rejected' || next.status === 'conflict')) {
      await this.notifications.notifySyncProblem(next);
    }
    return next;
  }

  private applyResult(op: SyncOperation, result: SyncSendResult): SyncOperation {
    const now = this.clock.nowIso();
    switch (result.kind) {
      case 'accepted':
      case 'duplicate':
        return { ...op, status: 'synced', syncedAt: now, error: null, nextAttemptAt: null };
      case 'rejected':
        return { ...op, status: 'rejected', error: { code: result.code, message: result.message, retryable: false }, nextAttemptAt: null };
      case 'conflict':
        return { ...op, status: 'conflict', error: { code: result.code ?? 'CONFLICT', message: result.message, retryable: false }, nextAttemptAt: null };
      case 'retryable': {
        const retryCount = op.retryCount + 1;
        const exhausted = retryCount >= this.config.maxAutomaticRetries;
        return {
          ...op,
          status: 'failed',
          retryCount,
          error: { code: result.code, message: result.message, retryable: !exhausted },
          nextAttemptAt: exhausted ? null : new Date(this.clock.now().getTime() + this.backoffMs(retryCount)).toISOString(),
        };
      }
    }
  }

  /** Exponential backoff with ±20% jitter, capped. */
  backoffMs(retryCount: number): number {
    const raw = Math.min(this.config.baseBackoffMs * 2 ** (retryCount - 1), this.config.maxBackoffMs);
    const jitter = raw * 0.2 * (Math.random() * 2 - 1);
    return Math.round(raw + jitter);
  }
}

const SENT_FIRST = ['trip', 'incident', 'delivery', 'position'];

/** Trip steps, incidents, proof of delivery, positions, then the rest; each in the order it was recorded. */
function sendingOrder({ entityType }: SyncOperation): number {
  const order = SENT_FIRST.indexOf(entityType);
  return order < 0 ? SENT_FIRST.length : order;
}
