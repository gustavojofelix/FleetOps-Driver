import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { EntityType } from '../../../core/models/entity-ref';
import { RecordSyncState } from '../../../core/models/sync-operation';
import { ConnectivityService } from '../../../core/services/connectivity.service';
import { SyncQueueService } from '../../../core/sync/sync-queue.service';
import { AppIconName } from '../../icons';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { Icon } from '../icon/icon';

const PRESENTATION: Record<RecordSyncState, { icon: AppIconName; tone: string; key: TranslationKey }> = {
  savedOnDevice: { icon: 'database', tone: 'neutral', key: 'sync.state.savedOnDevice' },
  pending: { icon: 'cloudUpload', tone: 'info', key: 'sync.state.pending' },
  synced: { icon: 'cloudCheck', tone: 'success', key: 'sync.state.synced' },
  failed: { icon: 'alert', tone: 'danger', key: 'sync.state.failed' },
  conflict: { icon: 'warning', tone: 'warning', key: 'sync.state.conflict' },
};

/**
 * Per-record synchronisation state: saved on device / pending / synchronised / failed.
 * "Synchronised" in demo mode means accepted by the local demo simulator.
 */
@Component({
  selector: 'app-sync-state-badge',
  imports: [Icon, TranslatePipe],
  templateUrl: './sync-state-badge.html',
  styleUrl: './sync-state-badge.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SyncStateBadge {
  private readonly queue = inject(SyncQueueService);
  private readonly connectivity = inject(ConnectivityService);

  readonly entityType = input.required<EntityType>();
  readonly entityId = input.required<string>();
  /** The record is a local draft that is intentionally not queued yet. */
  readonly localOnly = input(false);

  protected readonly state = computed<RecordSyncState>(() => {
    if (this.localOnly()) {
      return 'savedOnDevice';
    }
    const state = this.queue.stateFor(this.entityType(), this.entityId());
    if (state === 'pending' && !this.connectivity.online()) {
      return 'savedOnDevice';
    }
    return state ?? 'synced';
  });
  protected readonly presentation = computed(() => PRESENTATION[this.state()]);
  protected readonly waitingForNetwork = computed(
    () => !this.localOnly() && !this.connectivity.online() && this.queue.stateFor(this.entityType(), this.entityId()) === 'pending',
  );
}
