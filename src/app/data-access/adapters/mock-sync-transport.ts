import { inject, Injectable } from '@angular/core';
import { CURRENCY_CODES } from '../../core/models/money';
import { SyncOperation } from '../../core/models/sync-operation';
import { Clock } from '../../core/services/clock';
import { DemoSettingsService } from '../../core/services/demo-settings.service';
import { LocalDatabase } from '../../core/storage/local-database';
import { SyncSendResult, SyncTransport } from '../../core/sync/sync-transport';

/**
 * Local stand-in for the backend. It does NOT send data anywhere: it records operation IDs in
 * IndexedDB to emulate idempotent server behaviour, validates a few rules, and can simulate
 * outages and conflicts from the demo settings. The UI labels results as "demo simulator".
 */
@Injectable()
export class MockSyncTransport extends SyncTransport {
  readonly kind = 'mock' as const;
  private readonly db = inject(LocalDatabase);
  private readonly demo = inject(DemoSettingsService);
  private readonly clock = inject(Clock);

  async send(operation: SyncOperation): Promise<SyncSendResult> {
    const settings = this.demo.settings();
    if (settings.latencyMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, settings.latencyMs));
    }

    if (await this.db.get('mockServer', operation.id)) {
      return { kind: 'duplicate' };
    }
    if (settings.simulateServerErrors) {
      return { kind: 'retryable', code: 'SERVER_UNAVAILABLE', message: 'Simulated temporary server error (demo setting).' };
    }
    const validationError = validate(operation);
    if (validationError) {
      return { kind: 'rejected', code: 'VALIDATION_FAILED', message: validationError };
    }
    if (settings.simulateConflicts && operation.operationType === 'update' && operation.baseVersion !== null) {
      return { kind: 'conflict', serverVersion: operation.baseVersion + 1, message: 'Simulated newer server version (demo setting).' };
    }

    await this.db.put('mockServer', {
      id: operation.id,
      entityType: operation.entityType,
      entityId: operation.entityId,
      receivedAt: this.clock.nowIso(),
    });
    return { kind: 'accepted', serverVersion: null };
  }
}

/** Mirrors a subset of the validation the real backend must perform. */
function validate(operation: SyncOperation): string | null {
  if (operation.entityType !== 'expense' || typeof operation.payload !== 'object' || operation.payload === null) {
    return null;
  }
  const amount = (operation.payload as { amount?: { amountMinor?: unknown; currency?: unknown } }).amount;
  if (!amount || typeof amount.amountMinor !== 'number' || amount.amountMinor <= 0) {
    return 'Expense amount must be greater than zero.';
  }
  if (!(CURRENCY_CODES as readonly unknown[]).includes(amount.currency)) {
    return 'Unsupported currency.';
  }
  return null;
}
