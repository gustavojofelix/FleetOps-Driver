import { computed, inject, Injectable, signal } from '@angular/core';
import { ExpenseRepository } from '../../data-access/repositories/expense.repository';
import { DomainRuleError } from '../../shared/utils/errors';
import { newId } from '../../shared/utils/id';
import { sumByCurrency, toMinorUnits } from '../../shared/utils/money';
import { SessionStore } from '../auth/session-store';
import { APP_CONFIG } from '../config/app-config';
import { Expense, ExpenseCategory } from '../models/expense';
import { ExpenseAttachment } from '../models/expense-attachment';
import { Money } from '../models/money';
import { Clock } from '../services/clock';
import { NotificationCenter } from '../services/notification-center.service';
import { SyncQueueService } from '../sync/sync-queue.service';
import { canEditExpense, canMoveExpense, ExpenseInput, validateExpense } from './expense-rules';

export interface ExpenseDraftInput extends ExpenseInput {
  tripId: string | null;
  vehicleId: string;
  station: string;
  receipt: ExpenseAttachment | null;
  fullTank?: boolean;
}

export interface CategoryTotal {
  category: ExpenseCategory;
  totals: Money[];
  count: number;
}

@Injectable({ providedIn: 'root' })
export class ExpenseService {
  private readonly repository = inject(ExpenseRepository);
  private readonly queue = inject(SyncQueueService);
  private readonly sessions = inject(SessionStore);
  private readonly clock = inject(Clock);
  private readonly config = inject(APP_CONFIG);
  private readonly notifications = inject(NotificationCenter);

  readonly expenses = signal<Expense[]>([]);
  readonly loaded = signal(false);

  readonly awaitingSubmission = computed(() => this.expenses().filter((e) => e.status === 'draft' || e.status === 'rejected'));
  readonly inReview = computed(() => this.expenses().filter((e) => e.status === 'submitted' || e.status === 'underReview'));

  /** Totals per category, kept per currency — currencies are never mixed. */
  readonly totalsByCategory = computed<CategoryTotal[]>(() => {
    const groups = new Map<ExpenseCategory, Expense[]>();
    for (const expense of this.expenses()) {
      groups.set(expense.category, [...(groups.get(expense.category) ?? []), expense]);
    }
    return [...groups.entries()]
      .map(([category, items]) => ({ category, totals: sumByCurrency(items.map((e) => e.amount)), count: items.length }))
      .sort((a, b) => b.count - a.count);
  });

  /** `force` asks the backend even if the expenses were read a moment ago. */
  async load(options: { force?: boolean } = {}): Promise<void> {
    await this.repository.refresh(options.force ?? false);
    this.expenses.set(await this.reopenRefused(await this.repository.listMine()));
    this.loaded.set(true);
  }

  /** What the server refused never reached the office: it is a draft again, for the driver to correct. */
  private async reopenRefused(expenses: Expense[]): Promise<Expense[]> {
    const result: Expense[] = [];
    for (const expense of expenses) {
      const refusal = expense.status === 'submitted' ? this.queue.refusalOf('expense', expense.id) : null;
      if (refusal?.status !== 'rejected') {
        result.push(expense);
        continue;
      }
      const submittedAt = refusal.operationType === 'create' ? null : expense.submittedAt;
      result.push(
        await this.repository
          .save({ ...expense, status: 'draft', submittedAt }, expense.version)
          // Another read did it at the same time.
          .catch(async () => (await this.repository.getById(expense.id)) ?? expense),
      );
    }
    return result;
  }

  private async forgetRefusal(expenseId: string): Promise<void> {
    const refusal = this.queue.refusalOf('expense', expenseId);
    if (refusal) {
      await this.queue.discard(refusal.id);
    }
  }

  async getById(id: string): Promise<Expense | null> {
    return this.repository.getById(id);
  }

  forTrip(tripId: string): Expense[] {
    return this.expenses().filter((expense) => expense.tripId === tripId);
  }

  /** Creates or updates a draft on the device. Drafts are not sent for synchronisation. */
  async saveDraft(input: ExpenseDraftInput, existing: Expense | null): Promise<Expense> {
    if (existing && !canEditExpense(existing.status)) {
      throw new DomainRuleError(['expenseNotEditable']);
    }
    const validation = validateExpense(input, this.clock.now(), this.config.anomalies.receiptRequiredAboveMinor);
    if (!validation.valid) {
      throw new DomainRuleError(Object.keys(validation.errors));
    }
    const session = this.sessions.require();
    const now = this.clock.nowIso();
    const currency = input.currency!;
    const expense: Expense = {
      id: existing?.id ?? newId('exp'),
      organizationId: session.organizationId,
      tripId: input.tripId,
      driverId: session.driverId,
      vehicleId: input.vehicleId,
      category: input.category!,
      amount: { amountMinor: toMinorUnits(input.amount!), currency },
      transactionDate: new Date(input.transactionDate!).toISOString(),
      supplier: input.supplier.trim(),
      description: input.description.trim(),
      odometerKm: input.odometerKm,
      fuel:
        input.category === 'fuel'
          ? { litres: input.litres!, pricePerLitre: { amountMinor: toMinorUnits(input.pricePerLitre!), currency }, station: input.station.trim() || input.supplier.trim(), fullTank: input.fullTank ?? true }
          : null,
      receipt: input.receipt,
      // Editing a rejected expense turns it back into a draft until resubmitted.
      status: 'draft',
      rejectionReason: existing?.rejectionReason ?? null,
      submittedAt: existing?.submittedAt ?? null,
      reviewedAt: existing?.reviewedAt ?? null,
      reviewIsDemo: false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      version: existing?.version ?? 0,
    };
    const saved = await this.repository.save(expense, existing?.version ?? null);
    this.upsert(saved);
    return saved;
  }

  async submit(expense: Expense): Promise<Expense> {
    if (!canMoveExpense(expense.status, 'submitted')) {
      throw new DomainRuleError(['expenseNotSubmittable']);
    }
    const now = this.clock.nowIso();
    const wasSentBefore = expense.submittedAt !== null;
    await this.forgetRefusal(expense.id);
    const saved = await this.repository.save({ ...expense, status: 'submitted', submittedAt: now, updatedAt: now }, expense.version);
    await this.queue.enqueue({
      entityType: 'expense',
      entityId: saved.id,
      operationType: wasSentBefore ? 'update' : 'create',
      payload: saved,
      baseVersion: wasSentBefore ? expense.version : null,
    });
    this.upsert(saved);
    return saved;
  }

  async deleteDraft(expense: Expense): Promise<void> {
    if (expense.status !== 'draft' || expense.submittedAt !== null) {
      throw new DomainRuleError(['expenseNotDeletable']);
    }
    await this.repository.deleteDraft(expense.id);
    await this.forgetRefusal(expense.id);
    this.expenses.update((list) => list.filter((e) => e.id !== expense.id));
  }

  /**
   * DEMO ONLY: simulates the back-office review so the full status flow can be shown.
   * A driver can never approve expenses; real approval happens server-side by an authorised role.
   */
  async simulateReview(expense: Expense, decision: 'underReview' | 'approved' | 'rejected', reason = ''): Promise<Expense> {
    if (!this.config.demoMode || !canMoveExpense(expense.status, decision)) {
      throw new DomainRuleError(['expenseReviewNotAllowed']);
    }
    const now = this.clock.nowIso();
    const saved = await this.repository.save(
      {
        ...expense,
        status: decision,
        reviewedAt: decision === 'underReview' ? expense.reviewedAt : now,
        rejectionReason: decision === 'rejected' ? reason.trim() || null : null,
        reviewIsDemo: true,
        updatedAt: now,
      },
      expense.version,
    );
    this.upsert(saved);
    if (decision !== 'underReview') {
      await this.notifications.add(
        decision === 'approved' ? 'expenseApproved' : 'expenseRejected',
        { supplier: saved.supplier },
        { type: 'expense', id: saved.id },
        'normal',
      );
    }
    return saved;
  }

  private upsert(expense: Expense): void {
    this.expenses.update((list) => {
      const others = list.filter((e) => e.id !== expense.id);
      return [expense, ...others].sort((a, b) => b.transactionDate.localeCompare(a.transactionDate));
    });
  }
}
