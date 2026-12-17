import { SyncOperation } from '../models/sync-operation';

/** Result of submitting one operation to the backend. */
export type SyncSendResult =
  | { kind: 'accepted'; serverVersion: number | null }
  /** The server already processed this operation ID (idempotent replay). */
  | { kind: 'duplicate' }
  /** Temporary problem (network, 5xx, rate limit): try again later. */
  | { kind: 'retryable'; code: string; message: string }
  /** The server rejected the data (validation, authorisation): retrying will not help. */
  | { kind: 'rejected'; code: string; message: string }
  /** The record changed on the server and the operation no longer fits it. */
  | { kind: 'conflict'; serverVersion: number | null; code?: string; message: string };

/**
 * Sends queued operations to the backend. The mock adapter simulates a server locally; the
 * Supabase adapter calls `driver_apply_operation()`, which applies each operation once.
 * `code` values with a text under `sync.problems` are shown to the driver in their language.
 */
export abstract class SyncTransport {
  /** Human-readable adapter name shown in the sync centre ("Demo simulator", "Supabase"). */
  abstract readonly kind: 'mock' | 'remote';
  abstract send(operation: SyncOperation): Promise<SyncSendResult>;
}
