import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { TranslationService } from '../../../core/i18n/translation.service';
import { ConnectivityService } from '../../../core/services/connectivity.service';
import { SyncEngine } from '../../../core/sync/sync-engine.service';
import { SyncQueueService } from '../../../core/sync/sync-queue.service';
import { AppIconName } from '../../icons';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { Icon } from '../icon/icon';

interface IndicatorView {
  icon: AppIconName;
  key: TranslationKey;
  tone: 'ok' | 'busy' | 'pending' | 'offline' | 'attention';
  spin: boolean;
}

/** Compact connectivity + synchronisation chip in the header. Opens the sync centre. */
@Component({
  selector: 'app-sync-status-indicator',
  imports: [RouterLink, Icon, TranslatePipe],
  templateUrl: './sync-status-indicator.html',
  styleUrl: './sync-status-indicator.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SyncStatusIndicator {
  private readonly connectivity = inject(ConnectivityService);
  private readonly queue = inject(SyncQueueService);
  private readonly engine = inject(SyncEngine);
  private readonly i18n = inject(TranslationService);

  protected readonly pending = this.queue.pendingCount;

  protected readonly view = computed<IndicatorView>(() => {
    if (this.queue.attentionCount() > 0) {
      return { icon: 'alert', key: 'sync.indicator.attention', tone: 'attention', spin: false };
    }
    if (!this.connectivity.online()) {
      return { icon: 'cloudOff', key: 'sync.indicator.offline', tone: 'offline', spin: false };
    }
    if (this.engine.state() === 'syncing') {
      return { icon: 'refresh', key: 'sync.indicator.syncing', tone: 'busy', spin: true };
    }
    if (this.pending() > 0) {
      return { icon: 'cloudUpload', key: 'sync.indicator.pending', tone: 'pending', spin: false };
    }
    return { icon: 'cloudCheck', key: 'sync.indicator.upToDate', tone: 'ok', spin: false };
  });

  protected readonly ariaLabel = computed(() =>
    this.i18n.t('sync.indicator.ariaLabel', { state: this.i18n.t(this.view().key), count: this.pending() }),
  );
}
