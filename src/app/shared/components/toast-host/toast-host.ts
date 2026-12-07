import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ToastService, ToastTone } from '../../../core/services/toast.service';
import { AppIconName } from '../../icons';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { Icon } from '../icon/icon';

const ICONS: Record<ToastTone, AppIconName> = { success: 'check', info: 'info', warning: 'warning', danger: 'alert' };

@Component({
  selector: 'app-toast-host',
  imports: [Icon, TranslatePipe],
  templateUrl: './toast-host.html',
  styleUrl: './toast-host.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToastHost {
  protected readonly toasts = inject(ToastService);
  protected readonly icons = ICONS;
}
