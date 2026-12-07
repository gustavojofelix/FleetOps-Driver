import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { Expense, ExpenseCategory, ExpenseStatus } from '../../../core/models/expense';
import { AppIconName } from '../../icons';
import { AppDatePipe, MoneyPipe } from '../../pipes/format.pipes';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { Icon } from '../icon/icon';
import { SyncStateBadge } from '../sync-state-badge/sync-state-badge';

export const CATEGORY_ICONS: Record<ExpenseCategory, AppIconName> = {
  fuel: 'fuel',
  tolls: 'milestone',
  parking: 'mapPin',
  allowance: 'receipt',
  loading: 'package',
  repairs: 'wrench',
  accommodation: 'building',
  other: 'receipt',
};

const STATUS_TONES: Record<ExpenseStatus, string> = {
  draft: 'neutral',
  submitted: 'info',
  underReview: 'info',
  approved: 'success',
  rejected: 'danger',
};

@Component({
  selector: 'app-expense-card',
  imports: [RouterLink, Icon, SyncStateBadge, TranslatePipe, MoneyPipe, AppDatePipe],
  templateUrl: './expense-card.html',
  styleUrl: './expense-card.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExpenseCard {
  readonly expense = input.required<Expense>();
  /** Number of rule-based hints flagged for this expense. */
  readonly hintCount = input(0);

  protected readonly icon = computed(() => CATEGORY_ICONS[this.expense().category]);
  protected readonly categoryKey = computed<TranslationKey>(() => `expenses.categories.${this.expense().category}`);
  protected readonly statusKey = computed<TranslationKey>(() => `expenses.status.${this.expense().status}`);
  protected readonly statusTone = computed(() => STATUS_TONES[this.expense().status]);
}
