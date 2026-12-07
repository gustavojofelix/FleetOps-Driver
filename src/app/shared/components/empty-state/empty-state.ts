import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { AppIconName } from '../../icons';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { Icon } from '../icon/icon';

@Component({
  selector: 'app-empty-state',
  imports: [Icon, TranslatePipe],
  templateUrl: './empty-state.html',
  styleUrl: './empty-state.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EmptyState {
  readonly icon = input<AppIconName>('info');
  readonly titleKey = input.required<TranslationKey>();
  readonly messageKey = input<TranslationKey | null>(null);
  readonly actionKey = input<TranslationKey | null>(null);
  readonly action = output<void>();
}
