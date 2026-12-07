import { DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { App } from '@capacitor/app';
import { PluginListenerHandle } from '@capacitor/core';
import { errorMessage } from '../../shared/utils/errors';
import { SessionStore } from '../auth/session-store';
import { APP_CONFIG } from '../config/app-config';
import { SyncOperation } from '../models/sync-operation';
import { Clock } from '../services/clock';
import { ConnectivityService } from '../services/connectivity.service';
import { NotificationCenter } from '../services/notification-center.service';
import { SyncQueueService } from './sync-queue.service';
import { SyncSendResult, SyncTransport } from './sync-transport';

export type SyncEngineState = 'idle' | 'syncing';

/**
 * Drains the sync queue through the `SyncTransport` when the device is online.
 * Triggers: connectivity restored, app resumed, periodic sweep, new work enqueued, manual retry.
 *
 * Ordering: operations are sent oldest-first; if one fails for a record, later operations
 * for the same record wait so the server never sees changes out of order.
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

  private running: Promise<void> | null = null;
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
    this.running ??= this.drain(options.manual ?? false).finally(() => {
      this.running = null;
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

  private async drain(manual: boolean): Promise<void> {
    this.state.set('syncing');
    try {
      const blockedEntities = new Set<string>();
      const now = this.clock.now().getTime();
      const candidates = this.queue
        .operations()
        .filter((op) => op.status === 'pending' || (op.status === 'failed' && op.error?.retryable && op.nextAttemptAt !== null));

      for (const op of candidates) {
        const entityKey = `${op.entityType}:${op.entityId}`;
        if (blockedEntities.has(entityKey)) {
          continue;
        }
        if (!manual && op.nextAttemptAt && Date.parse(op.nextAttemptAt) > now) {
          blockedEntities.add(entityKey);
          continue;
        }
        if (!this.connectivity.online()) {
          break;
        }
        const succeeded = await this.sendOne(op);
        if (!succeeded) {
          blockedEntities.add(entityKey);
        }
      }
      this.lastCompletedAt.set(this.clock.nowIso());
      await this.queue.prune();
    } finally {
      this.state.set('idle');
    }
  }

  private async sendOne(op: SyncOperation): Promise<boolean> {
    const attemptAt = this.clock.nowIso();
    const inProgress: SyncOperation = { ...op, status: 'inProgress', lastAttemptAt: attemptAt, updatedAt: attemptAt };
    await this.queue.persist(inProgress);

    let result: SyncSendResult;
    try {
      result = await this.transport.send(inProgress);
    } catch (error) {
      result = { kind: 'retryable', code: 'NETWORK_ERROR', message: errorMessage(error) };
    }
    const next = this.applyResult(inProgress, result);
    await this.queue.persist(next);

    if ((next.status === 'failed' && !next.error?.retryable) || next.status === 'rejected' || next.status === 'conflict') {
      await this.notifications.notifySyncProblem(next);
    }
    return next.status === 'synced';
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
        return { ...op, status: 'conflict', error: { code: 'CONFLICT', message: result.message, retryable: false }, nextAttemptAt: null };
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
