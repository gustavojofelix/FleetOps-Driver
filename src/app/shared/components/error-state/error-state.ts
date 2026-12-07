import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { Icon } from '../icon/icon';

@Component({
  selector: 'app-error-state',
  imports: [Icon, TranslatePipe],
  templateUrl: './error-state.html',
  styleUrl: './error-state.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ErrorState {
  readonly messageKey = input<TranslationKey>('common.errors.loadFailed');
  readonly retryable = input(true);
  readonly retry = output<void>();
}
