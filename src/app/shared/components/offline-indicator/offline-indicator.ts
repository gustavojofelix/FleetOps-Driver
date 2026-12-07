import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ConnectivityService } from '../../../core/services/connectivity.service';
import { SyncQueueService } from '../../../core/sync/sync-queue.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { Icon } from '../icon/icon';

/** Banner shown while offline, explaining that work is kept on the device. */
@Component({
  selector: 'app-offline-indicator',
  imports: [Icon, TranslatePipe],
  templateUrl: './offline-indicator.html',
  styleUrl: './offline-indicator.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OfflineIndicator {
  protected readonly connectivity = inject(ConnectivityService);
  protected readonly pending = inject(SyncQueueService).pendingCount;
}
