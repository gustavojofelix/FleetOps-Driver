import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { SyncOperation, SyncOperationStatus } from '../../../core/models/sync-operation';
import { ConnectivityService } from '../../../core/services/connectivity.service';
import { SyncEngine } from '../../../core/sync/sync-engine.service';
import { SyncQueueService } from '../../../core/sync/sync-queue.service';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { Icon } from '../../../shared/components/icon/icon';
import { AppIconName } from '../../../shared/icons';
import { AppDatePipe } from '../../../shared/pipes/format.pipes';
import { TranslateDynamicPipe, TranslatePipe } from '../../../shared/pipes/translate.pipe';

const STATUS_VIEW: Record<SyncOperationStatus, { icon: AppIconName; tone: string }> = {
  pending: { icon: 'cloudUpload', tone: 'info' },
  inProgress: { icon: 'refresh', tone: 'info' },
  synced: { icon: 'cloudCheck', tone: 'success' },
  failed: { icon: 'alert', tone: 'warning' },
  rejected: { icon: 'fail', tone: 'danger' },
  conflict: { icon: 'warning', tone: 'danger' },
};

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

  protected readonly open = computed(() => [...this.queue.openOperations()].reverse());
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

  protected entityKey(op: SyncOperation): string {
    return `sync.entities.${op.entityType}`;
  }

  protected operationKey(op: SyncOperation): TranslationKey {
    return `sync.operations.${op.operationType}`;
  }

  protected syncNow(): void {
    void this.engine.syncNow({ manual: true });
  }

  protected retry(op: SyncOperation): void {
    void this.engine.retry(op.id);
  }

  protected keepLocal(op: SyncOperation): void {
    void this.engine.keepLocalVersion(op.id);
  }
}
