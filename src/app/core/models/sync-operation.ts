import { IsoDateTime } from './common';
import { EntityType } from './entity-ref';

export type SyncOperationType = 'create' | 'update' | 'transition';

export type SyncOperationStatus = 'pending' | 'inProgress' | 'synced' | 'failed' | 'rejected' | 'conflict';

export interface SyncError {
  code: string;
  message: string;
  retryable: boolean;
}

/** A queued change waiting to reach the backend. Persisted in IndexedDB. */
export interface SyncOperation {
  /** Stable, client-generated ID; doubles as the idempotency key sent to the server. */
  id: string;
  organizationId: string;
  /** Who recorded it. Missing on operations queued by earlier versions of the app. */
  driverId?: string;
  entityType: EntityType;
  entityId: string;
  operationType: SyncOperationType;
  payload: unknown;
  /** Local entity version the change was based on, for conflict detection. */
  baseVersion: number | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  retryCount: number;
  lastAttemptAt: IsoDateTime | null;
  nextAttemptAt: IsoDateTime | null;
  status: SyncOperationStatus;
  error: SyncError | null;
  syncedAt: IsoDateTime | null;
}

/** User-facing synchronisation state of a single record. */
export type RecordSyncState = 'savedOnDevice' | 'pending' | 'synced' | 'failed' | 'conflict';
