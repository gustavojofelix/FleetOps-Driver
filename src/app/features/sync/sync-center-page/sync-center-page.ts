import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { TranslationService } from '../../../core/i18n/translation.service';
import { DeliveryConfirmation } from '../../../core/models/delivery-confirmation';
import { Expense } from '../../../core/models/expense';
import { Incident } from '../../../core/models/incident';
import { SyncError, SyncOperation, SyncOperationStatus } from '../../../core/models/sync-operation';
import { TripTransitionPayload } from '../../../core/models/trip-transition';
import { ConnectivityService } from '../../../core/services/connectivity.service';
import { SyncEngine } from '../../../core/sync/sync-engine.service';
import { SyncQueueService } from '../../../core/sync/sync-queue.service';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { Icon } from '../../../shared/components/icon/icon';
import { AppIconName } from '../../../shared/icons';
import { AppDatePipe } from '../../../shared/pipes/format.pipes';
import { TranslateDynamicPipe, TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { syncProblemKey } from '../../../shared/utils/sync-problem';

const STATUS_VIEW: Record<SyncOperationStatus, { icon: AppIconName; tone: string }> = {
  pending: { icon: 'cloudUpload', tone: 'info' },
  inProgress: { icon: 'refresh', tone: 'info' },
  synced: { icon: 'cloudCheck', tone: 'success' },
  failed: { icon: 'alert', tone: 'warning' },
  rejected: { icon: 'fail', tone: 'danger' },
  conflict: { icon: 'warning', tone: 'danger' },
};

/** Records the office takes or refuses as they are; a trip step always is one. */
const DECIDED_BY_OFFICE: readonly SyncOperation['entityType'][] = ['expense', 'delivery', 'incident', 'inspection'];

function isWaitingPosition(op: SyncOperation): boolean {
  return op.entityType === 'position' && (op.status !== 'failed' || op.error?.retryable === true);
}

/** Review of every queued change: what is only on the device, what was sent, what failed. */
@Component({
  selector: 'app-sync-center-page',
  imports: [Icon, EmptyState, TranslatePipe, TranslateDynamicPipe, AppDatePipe],
  templateUrl: './sync-center-page.html',
  styleUrl: './sync-center-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SyncCenterPage {
  protected readonly queue = inject(SyncQueueService);
  protected readonly engine = inject(SyncEngine);
  protected readonly connectivity = inject(ConnectivityService);
  protected readonly statusView = STATUS_VIEW;
  private readonly i18n = inject(TranslationService);

  /** A day without a signal leaves dozens of them, with nothing to decide: they are only counted. */
  protected readonly waitingPositions = computed(() => this.queue.openOperations().filter(isWaitingPosition).length);
  protected readonly open = computed(() =>
    this.queue
      .openOperations()
      .filter((op) => !isWaitingPosition(op))
      .reverse(),
  );
  protected readonly recent = computed(() =>
    this.queue
      .operations()
      .filter((op) => op.status === 'synced')
      .slice(-10)
      .reverse(),
  );

  protected statusKey(op: SyncOperation): TranslationKey {
    if (op.status === 'failed' && !op.error?.retryable) {
      return 'sync.status.failedManual';
    }
    return `sync.status.${op.status}`;
  }

  /** A trip step is named after what the driver did: "Departed", "Delay reported". */
  protected operationKey(op: SyncOperation): string {
    const step = `trips.events.types.${this.transition(op)?.event?.type}`;
    return this.i18n.has(step) ? step : `sync.operations.${op.operationType}`;
  }

  protected entityName(op: SyncOperation): string {
    const detail =
      op.entityType === 'expense'
        ? (op.payload as Partial<Expense> | null)?.supplier
        : op.entityType === 'delivery'
          ? (op.payload as Partial<DeliveryConfirmation> | null)?.receiverName
          : op.entityType === 'incident'
            ? this.i18n.translate(`incidents.types.${(op.payload as Incident).type}`)
            : null;
    const entity = this.i18n.translate(`sync.entities.${op.entityType}`);
    return this.transition(op)?.trip?.reference ?? (detail ? `${entity} · ${detail}` : entity);
  }

  protected problem(error: SyncError): string {
    // The demo simulator explains itself; the backend answers with codes.
    return this.engine.transportKind === 'mock' ? error.message : this.i18n.translate(syncProblemKey(this.i18n, error.code));
  }

  /** The server's decision is final: there is nothing to send again as it is. */
  protected isFinal(op: SyncOperation): boolean {
    const decided = op.operationType === 'transition' || (DECIDED_BY_OFFICE.includes(op.entityType) && this.engine.transportKind === 'remote');
    return decided && (op.status === 'conflict' || op.status === 'rejected');
  }

  protected finalKey(op: SyncOperation): TranslationKey {
    if (op.entityType === 'delivery') {
      return 'sync.deliveryRefusedExplain';
    }
    if (op.entityType === 'incident' || op.entityType === 'inspection') {
      return 'sync.reportRefusedExplain';
    }
    if (op.entityType !== 'expense') {
      return 'sync.refusedExplain';
    }
    return op.status === 'rejected' ? 'sync.expenseRefusedExplain' : 'sync.expenseClosedExplain';
  }

  protected syncNow(): void {
    void this.engine.syncNow({ manual: true });
  }

  protected retry(op: SyncOperation): void {
    void this.engine.retry(op.id);
  }

  protected dismiss(op: SyncOperation): void {
    void this.engine.dismiss(op.id);
  }

  private transition(op: SyncOperation): Partial<TripTransitionPayload> | null {
    return op.operationType === 'transition' ? (op.payload as Partial<TripTransitionPayload> | null) : null;
  }

  protected keepLocal(op: SyncOperation): void {
    void this.engine.keepLocalVersion(op.id);
  }
}
