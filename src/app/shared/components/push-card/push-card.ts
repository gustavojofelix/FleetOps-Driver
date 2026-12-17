import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { APP_CONFIG } from '../../../core/config/app-config';
import { PushService } from '../../../core/services/push.service';
import { ToastService } from '../../../core/services/toast.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { Icon } from '../icon/icon';

/** Whether the office's messages reach this phone with the app closed, and the switch for it. */
@Component({
  selector: 'app-push-card',
  imports: [Icon, TranslatePipe],
  templateUrl: './push-card.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PushCard {
  private readonly push = inject(PushService);
  private readonly toast = inject(ToastService);
  protected readonly demo = inject(APP_CONFIG).demoMode;
  protected readonly state = this.push.state;
  protected readonly busy = signal(false);

  protected async toggle(): Promise<void> {
    this.busy.set(true);
    try {
      if (this.state() === 'on') {
        await this.push.disable();
      } else if (await this.push.enable()) {
        this.toast.show('notifications.push.enabled', 'success');
      }
    } catch {
      this.toast.show('common.errors.actionFailed', 'danger');
    } finally {
      this.busy.set(false);
    }
  }
}
