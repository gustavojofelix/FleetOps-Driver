import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AiAssistantService } from '../../../core/ai/ai-assistant.service';
import { AnomalyHint } from '../../../core/ai/expense-anomaly-rules';
import { ExpenseService } from '../../../core/domain/expense.service';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { ExpenseCategory, ExpenseStatus } from '../../../core/models/expense';
import { TripStore } from '../../../core/services/trip-store.service';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { CATEGORY_ICONS, ExpenseCard } from '../../../shared/components/expense-card/expense-card';
import { Icon } from '../../../shared/components/icon/icon';
import { LoadingState } from '../../../shared/components/loading-state/loading-state';
import { MoneyPipe } from '../../../shared/pipes/format.pipes';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

type ExpenseFilter = 'all' | 'toSubmit' | 'inReview' | 'decided';

const FILTER_STATUSES: Record<ExpenseFilter, readonly ExpenseStatus[] | null> = {
  all: null,
  toSubmit: ['draft', 'rejected'],
  inReview: ['submitted', 'underReview'],
  decided: ['approved', 'recorded'],
};

const FILTERS: readonly { value: ExpenseFilter; labelKey: TranslationKey }[] = [
  { value: 'all', labelKey: 'expenses.filters.all' },
  { value: 'toSubmit', labelKey: 'expenses.filters.toSubmit' },
  { value: 'inReview', labelKey: 'expenses.filters.inReview' },
  { value: 'decided', labelKey: 'expenses.filters.approved' },
];

@Component({
  selector: 'app-expense-list-page',
  imports: [RouterLink, ExpenseCard, EmptyState, LoadingState, Icon, TranslatePipe, MoneyPipe],
  templateUrl: './expense-list-page.html',
  styleUrl: './expense-list-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExpenseListPage {
  protected readonly expenses = inject(ExpenseService);
  private readonly trips = inject(TripStore);
  protected readonly ai = inject(AiAssistantService);

  protected readonly filters = FILTERS;
  protected readonly categoryIcons = CATEGORY_ICONS;
  protected readonly filter = signal<ExpenseFilter>('all');
  protected readonly hints = signal<AnomalyHint[]>([]);

  protected readonly visible = computed(() => {
    const statuses = FILTER_STATUSES[this.filter()];
    return this.expenses.expenses().filter((expense) => !statuses || statuses.includes(expense.status));
  });

  protected readonly hintCounts = computed(() => {
    const counts = new Map<string, number>();
    for (const hint of this.hints()) {
      if (hint.expenseId) {
        counts.set(hint.expenseId, (counts.get(hint.expenseId) ?? 0) + 1);
      }
    }
    return counts;
  });

  constructor() {
    effect(() => {
      const expenses = this.expenses.expenses();
      const trips = this.trips.trips();
      if (this.ai.enabled()) {
        void this.ai.expenseHints(expenses, trips).then((hints) => this.hints.set(hints));
      } else {
        this.hints.set([]);
      }
    });
  }

  protected categoryKey(category: ExpenseCategory): TranslationKey {
    return `expenses.categories.${category}`;
  }
}
