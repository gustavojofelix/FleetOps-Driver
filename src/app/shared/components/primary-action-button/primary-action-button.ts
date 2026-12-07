import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { AppIconName } from '../../icons';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { Icon } from '../icon/icon';

/** Large, thumb-friendly main action with an inline busy state. */
@Component({
  selector: 'app-primary-action-button',
  imports: [Icon, TranslatePipe],
  templateUrl: './primary-action-button.html',
  styleUrl: './primary-action-button.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PrimaryActionButton {
  readonly labelKey = input.required<TranslationKey>();
  readonly icon = input<AppIconName | null>(null);
  readonly tone = input<'primary' | 'success' | 'danger' | 'secondary'>('primary');
  readonly busy = input(false);
  readonly disabled = input(false);
  readonly type = input<'button' | 'submit'>('button');
  readonly pressed = output<void>();
}
