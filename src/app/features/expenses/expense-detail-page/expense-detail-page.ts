import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AiAssistantService } from '../../../core/ai/ai-assistant.service';
import { APP_CONFIG } from '../../../core/config/app-config';
import { canEditExpense } from '../../../core/domain/expense-rules';
import { ExpenseService } from '../../../core/domain/expense.service';
import { LocaleFormatService } from '../../../core/i18n/locale-format.service';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { TranslationService } from '../../../core/i18n/translation.service';
import { AiInsight } from '../../../core/models/ai-insight';
import { Expense, ExpenseStatus } from '../../../core/models/expense';
import { Clock } from '../../../core/services/clock';
import { DialogService } from '../../../core/services/dialog.service';
import { DriverContextService } from '../../../core/services/driver-context.service';
import { ToastService } from '../../../core/services/toast.service';
import { TripStore } from '../../../core/services/trip-store.service';
import { SyncQueueService } from '../../../core/sync/sync-queue.service';
import { AiInsightCard } from '../../../shared/components/ai-insight-card/ai-insight-card';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { Icon } from '../../../shared/components/icon/icon';
import { LoadingState } from '../../../shared/components/loading-state/loading-state';
import { PhotoAttachment } from '../../../shared/components/photo-attachment/photo-attachment';
import { StatusTimeline, TimelineItem } from '../../../shared/components/status-timeline/status-timeline';
import { SyncStateBadge } from '../../../shared/components/sync-state-badge/sync-state-badge';
import { AppDatePipe, AppNumberPipe, MoneyPipe } from '../../../shared/pipes/format.pipes';
import { TranslateDynamicPipe, TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { newId } from '../../../shared/utils/id';
import { syncProblemKey } from '../../../shared/utils/sync-problem';

const FLOW: readonly ExpenseStatus[] = ['draft', 'submitted', 'underReview'];

@Component({
  selector: 'app-expense-detail-page',
  imports: [RouterLink, Icon, SyncStateBadge, StatusTimeline, PhotoAttachment, AiInsightCard, EmptyState, LoadingState, TranslatePipe, TranslateDynamicPipe, MoneyPipe, AppDatePipe, AppNumberPipe],
  templateUrl: './expense-detail-page.html',
  styleUrl: './expense-detail-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExpenseDetailPage {
  private readonly expenses = inject(ExpenseService);
  private readonly trips = inject(TripStore);
  private readonly dialogs = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslationService);
  private readonly format = inject(LocaleFormatService);
  private readonly clock = inject(Clock);
  private readonly queue = inject(SyncQueueService);
  protected readonly context = inject(DriverContextService);
  protected readonly ai = inject(AiAssistantService);
  protected readonly demoMode = inject(APP_CONFIG).demoMode;

  readonly expenseId = input.required<string>();

  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly hints = signal<AiInsight | null>(null);

  protected readonly expense = computed(() => this.expenses.expenses().find((e) => e.id === this.expenseId()) ?? null);
  protected readonly trip = computed(() => {
    const tripId = this.expense()?.tripId;
    return tripId ? this.trips.byId(tripId) : null;
  });
  /** Why the server did not accept it; the expense is a draft again. */
  protected readonly refusalKey = computed(() => {
    const refusal = this.expense()?.status === 'draft' ? this.queue.refusalOf('expense', this.expenseId()) : null;
    return refusal && !this.demoMode ? syncProblemKey(this.i18n, refusal.error?.code ?? '') : null;
  });
  protected readonly editable = computed(() => {
    const expense = this.expense();
    return expense !== null && canEditExpense(expense.status);
  });
  protected readonly receiptList = computed(() => {
    const receipt = this.expense()?.receipt;
    return receipt ? [receipt] : [];
  });

  protected readonly timeline = computed<TimelineItem[]>(() => {
    const expense = this.expense();
    if (!expense) {
      return [];
    }
    const reached = (status: ExpenseStatus) => {
      if (status === 'draft') {
        return true;
      }
      if (status === 'submitted') {
        return expense.status !== 'draft';
      }
      return ['underReview', 'approved', 'rejected'].includes(expense.status);
    };
    // The office has no separate "under review" step, and fuel needs no decision at all.
    const flow = this.demoMode ? FLOW : FLOW.filter((status) => status !== 'underReview');
    const recordsFuel = !this.demoMode && expense.category === 'fuel';
    const items: TimelineItem[] = flow.map((status) => ({
      id: status,
      icon: status === 'draft' ? 'pen' : status === 'submitted' ? 'cloudUpload' : 'hourglass',
      title: this.i18n.t(this.statusKey(status)),
      meta: status === 'submitted' && expense.submittedAt ? this.formatTime(expense.submittedAt) : null,
      state: expense.status === status ? 'current' : reached(status) ? 'done' : 'pending',
      stateLabel: this.i18n.t(reached(status) ? 'common.state.done' : 'common.state.pending'),
    }));
    if (recordsFuel) {
      const recorded = expense.status === 'recorded';
      items.push({
        id: 'recorded',
        icon: 'check',
        title: this.i18n.t('expenses.status.recorded'),
        meta: null,
        state: recorded ? 'done' : 'pending',
        stateLabel: this.i18n.t(recorded ? 'common.state.done' : 'common.state.pending'),
      });
      return items;
    }
    const decision: ExpenseStatus = expense.status === 'rejected' ? 'rejected' : 'approved';
    items.push({
      id: 'decision',
      icon: decision === 'rejected' ? 'fail' : 'check',
      title: this.i18n.t(expense.status === 'approved' || expense.status === 'rejected' ? this.statusKey(decision) : 'expenses.detail.decisionPending'),
      subtitle: expense.status === 'rejected' ? expense.rejectionReason : null,
      meta: expense.reviewedAt && (expense.status === 'approved' || expense.status === 'rejected') ? this.formatTime(expense.reviewedAt) : null,
      state: expense.status === 'approved' ? 'done' : expense.status === 'rejected' ? 'alert' : 'pending',
      stateLabel: this.i18n.t(expense.status === 'approved' || expense.status === 'rejected' ? 'common.state.done' : 'common.state.pending'),
    });
    return items;
  });

  constructor() {
    effect(() => {
      const expense = this.expense();
      const trips = this.trips.trips();
      if (expense && this.ai.enabled()) {
        void this.loadHints(expense, trips);
      } else {
        this.hints.set(null);
      }
    });
    void this.ensureLoaded();
  }

  protected statusKey(status: ExpenseStatus): TranslationKey {
    return `expenses.status.${status}`;
  }

  protected categoryKey(expense: Expense): TranslationKey {
    return `expenses.categories.${expense.category}`;
  }

  protected async submit(expense: Expense): Promise<void> {
    await this.guarded(async () => {
      await this.expenses.submit(expense);
      this.toast.show('expenses.toasts.submitted', 'success');
    });
  }

  protected async remove(expense: Expense): Promise<void> {
    const confirmed = await this.dialogs.confirm({
      titleKey: 'expenses.delete.title',
      messageKey: 'expenses.delete.message',
      confirmKey: 'common.actions.delete',
      tone: 'danger',
    });
    if (confirmed) {
      await this.guarded(async () => {
        await this.expenses.deleteDraft(expense);
        this.toast.show('expenses.toasts.deleted', 'info');
        await this.router.navigateByUrl('/expenses');
      });
    }
  }

  /** DEMO ONLY — simulates the back office. */
  protected async simulate(expense: Expense, decision: 'underReview' | 'approved' | 'rejected'): Promise<void> {
    let reason = '';
    if (decision === 'rejected') {
      const result = await this.dialogs.open({
        titleKey: 'expenses.demoReview.rejectTitle',
        messageKey: 'expenses.demoReview.rejectMessage',
        withNote: true,
        noteRequired: true,
        noteLabelKey: 'expenses.detail.rejectionReason',
        confirmKey: 'expenses.demoReview.reject',
        tone: 'danger',
      });
      if (!result.confirmed) {
        return;
      }
      reason = result.note;
    }
    await this.guarded(async () => {
      await this.expenses.simulateReview(expense, decision, reason);
      this.toast.show('expenses.demoReview.done', 'info');
    });
  }

  private async guarded(work: () => Promise<void>): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      await work();
    } catch {
      this.toast.show('common.errors.actionFailed', 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  private async ensureLoaded(): Promise<void> {
    if (!this.expenses.loaded()) {
      await this.expenses.load();
    }
    this.loading.set(false);
  }

  private async loadHints(expense: Expense, trips: ReturnType<TripStore['trips']>): Promise<void> {
    const all = await this.ai.expenseHints(this.expenses.expenses(), trips);
    const mine = all.filter((hint) => hint.expenseId === expense.id || (hint.expenseId === null && hint.tripId === expense.tripId && hint.params['category'] === expense.category));
    if (!mine.length) {
      this.hints.set(null);
      return;
    }
    this.hints.set({
      id: newId('ins'),
      kind: 'expenseAnomaly',
      provider: 'rules',
      generatedAt: this.clock.nowIso(),
      entity: { type: 'expense', id: expense.id },
      sections: [
        {
          titleKey: 'ai.anomaly.sectionTitle',
          items: mine.map((hint) => ({
            key: `ai.anomaly.codes.${hint.code}`,
            params: hint.code === 'budgetOverrun' ? { ...hint.params, category: this.i18n.translate(`expenses.categories.${hint.params['category']}`) } : hint.params,
            tone: hint.tone,
          })),
        },
      ],
      disclaimerKey: 'ai.disclaimer.anomaly',
    });
  }

  private formatTime(iso: string): string {
    return this.format.date(iso, 'dateTimeShort');
  }
}
