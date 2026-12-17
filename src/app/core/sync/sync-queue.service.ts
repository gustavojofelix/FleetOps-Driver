import { computed, inject, Injectable, signal } from '@angular/core';
import { newId } from '../../shared/utils/id';
import { SessionStore } from '../auth/session-store';
import { EntityType } from '../models/entity-ref';
import { RecordSyncState, SyncOperation, SyncOperationType } from '../models/sync-operation';
import { TripTransitionPayload } from '../models/trip-transition';
import { Clock } from '../services/clock';
import { LocalDatabase } from '../storage/local-database';
import { partitionValid } from '../storage/record-guards';

export interface EnqueueRequest {
  entityType: EntityType;
  entityId: string;
  operationType: SyncOperationType;
  payload: unknown;
  baseVersion: number | null;
  /** Supply a deterministic ID (e.g. the event ID) to make re-submission idempotent. */
  operationId?: string;
}

const OPEN_STATUSES = new Set<SyncOperation['status']>(['pending', 'inProgress', 'failed']);

/**
 * Persistent queue of changes waiting for the backend. Survives restarts (IndexedDB).
 *
 * - Operation IDs are stable and double as server idempotency keys.
 * - Re-enqueueing an existing ID is a no-op (duplicate submissions).
 * - Unsent `update`s for the same record are coalesced into the latest snapshot;
 *   `create` stays `create`. `transition` operations are never merged — each is an audit event.
 */
@Injectable({ providedIn: 'root' })
export class SyncQueueService {
  private readonly db = inject(LocalDatabase);
  private readonly clock = inject(Clock);
  private readonly sessions = inject(SessionStore);

  readonly operations = signal<SyncOperation[]>([]);

  readonly pendingCount = computed(
    () => this.operations().filter((op) => op.status === 'pending' || op.status === 'inProgress' || (op.status === 'failed' && op.error?.retryable)).length,
  );
  readonly attentionCount = computed(
    () => this.operations().filter((op) => op.status === 'rejected' || op.status === 'conflict' || (op.status === 'failed' && !op.error?.retryable)).length,
  );
  /** Never tried yet. A change here means there is something new to send. */
  readonly unattemptedIds = computed(() =>
    this.operations()
      .filter((op) => op.status === 'pending' && op.lastAttemptAt === null)
      .map((op) => op.id)
      .join(),
  );
  readonly openOperations = computed(() => this.operations().filter((op) => op.status !== 'synced'));

  async load(): Promise<void> {
    const { valid } = partitionValid('syncQueue', await this.db.getAll('syncQueue'));
    const session = this.sessions.session();
    // Operations survive sign-out but are only shown/sent for the driver who recorded them.
    const visible = session
      ? valid.filter((op) => op.organizationId === session.organizationId && (op.driverId === undefined || op.driverId === session.driverId))
      : [];
    // An operation stuck "in progress" means the app stopped mid-send; it is safe to resend (idempotent).
    const recovered = visible.map((op) => (op.status === 'inProgress' ? { ...op, status: 'pending' as const } : op));
    this.operations.set(recovered.sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
  }

  async enqueue(request: EnqueueRequest): Promise<SyncOperation> {
    const session = this.sessions.require();
    const now = this.clock.nowIso();

    if (request.operationId) {
      const existing = this.operations().find((op) => op.id === request.operationId) ?? (await this.db.get('syncQueue', request.operationId));
      if (existing) {
        return existing;
      }
    }

    if (request.operationType === 'update') {
      const mergeTarget = this.operations().find(
        (op) =>
          op.entityType === request.entityType &&
          op.entityId === request.entityId &&
          (op.operationType === 'update' || op.operationType === 'create') &&
          (op.status === 'pending' || (op.status === 'failed' && op.error?.retryable)),
      );
      if (mergeTarget) {
        const merged: SyncOperation = {
          ...mergeTarget,
          payload: request.payload,
          updatedAt: now,
          status: 'pending',
          nextAttemptAt: null,
        };
        await this.persist(merged);
        return merged;
      }
    }

    const operation: SyncOperation = {
      id: request.operationId ?? newId('op'),
      organizationId: session.organizationId,
      driverId: session.driverId,
      entityType: request.entityType,
      entityId: request.entityId,
      operationType: request.operationType,
      payload: request.payload,
      baseVersion: request.baseVersion,
      createdAt: now,
      updatedAt: now,
      retryCount: 0,
      lastAttemptAt: null,
      nextAttemptAt: null,
      status: 'pending',
      error: null,
      syncedAt: null,
    };
    await this.persist(operation);
    return operation;
  }

  /**
   * Records how sending went. An operation removed meanwhile (access taken away while it was on
   * its way) stays removed. Returns whether it was still there.
   */
  async update(operation: SyncOperation): Promise<boolean> {
    if (!(await this.db.putExisting('syncQueue', operation))) {
      return false;
    }
    this.operations.update((list) => list.map((op) => (op.id === operation.id ? operation : op)));
    return true;
  }

  async persist(operation: SyncOperation): Promise<void> {
    await this.db.put('syncQueue', operation);
    this.operations.update((list) => {
      const index = list.findIndex((op) => op.id === operation.id);
      if (index === -1) {
        return [...list, operation];
      }
      const next = [...list];
      next[index] = operation;
      return next;
    });
  }

  /** Drops an operation the server refused for good, once the driver has seen it. */
  async discard(operationId: string): Promise<void> {
    const operation = this.operations().find((op) => op.id === operationId);
    const event = (operation?.payload as Partial<TripTransitionPayload> | null | undefined)?.event;
    if (operation?.operationType === 'transition' && event) {
      // A step that did not count does not belong in the trip log either.
      await this.db.delete('tripEvents', event.id);
    }
    await this.db.delete('syncQueue', operationId);
    this.operations.update((list) => list.filter((op) => op.id !== operationId));
  }

  /** What the server did not accept of a record and is still waiting for the driver. */
  refusalOf(entityType: EntityType, entityId: string): SyncOperation | null {
    return (
      this.operations().find(
        (op) => op.entityType === entityType && op.entityId === entityId && (op.status === 'rejected' || op.status === 'conflict'),
      ) ?? null
    );
  }

  /** Returns `null` when the record has no queued history (seeded/synchronised data). */
  stateFor(entityType: EntityType, entityId: string): RecordSyncState | null {
    const ops = this.operations().filter((op) => op.entityType === entityType && op.entityId === entityId);
    if (ops.length === 0) {
      return null;
    }
    if (ops.some((op) => op.status === 'conflict')) {
      return 'conflict';
    }
    if (ops.some((op) => op.status === 'rejected' || (op.status === 'failed' && !op.error?.retryable))) {
      return 'failed';
    }
    if (ops.some((op) => OPEN_STATUSES.has(op.status))) {
      return 'pending';
    }
    return 'synced';
  }

  /** Removes synchronised operations older than `olderThanMs` to keep the queue small. */
  async prune(olderThanMs = 7 * 86_400_000): Promise<void> {
    const cutoff = this.clock.now().getTime() - olderThanMs;
    const stale = this.operations().filter((op) => op.status === 'synced' && op.syncedAt && Date.parse(op.syncedAt) < cutoff);
    for (const op of stale) {
      await this.db.delete('syncQueue', op.id);
    }
    if (stale.length) {
      const staleIds = new Set(stale.map((op) => op.id));
      this.operations.update((list) => list.filter((op) => !staleIds.has(op.id)));
    }
  }

  reset(): void {
    this.operations.set([]);
  }
}
