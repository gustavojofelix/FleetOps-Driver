import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { APP_CONFIG } from '../../../core/config/app-config';
import { ExpenseDraftInput, ExpenseService } from '../../../core/domain/expense.service';
import { canEditExpense, ExpenseField, ExpenseValidation, ExpenseWarningCode, validateExpense } from '../../../core/domain/expense-rules';
import { HasUnsavedChanges } from '../../../core/guards/auth.guards';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { AttachmentRef } from '../../../core/models/attachment-ref';
import { Expense, EXPENSE_CATEGORIES, ExpenseCategory } from '../../../core/models/expense';
import { ExpenseAttachment } from '../../../core/models/expense-attachment';
import { CURRENCY_CODES, CurrencyCode } from '../../../core/models/money';
import { CLOSED_TRIP_STATUSES } from '../../../core/models/trip-status';
import { Clock } from '../../../core/services/clock';
import { DriverContextService } from '../../../core/services/driver-context.service';
import { ToastService } from '../../../core/services/toast.service';
import { TripStore } from '../../../core/services/trip-store.service';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { Icon } from '../../../shared/components/icon/icon';
import { PhotoAttachment } from '../../../shared/components/photo-attachment/photo-attachment';
import { MoneyPipe } from '../../../shared/pipes/format.pipes';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { toMajorUnits, toMinorUnits } from '../../../shared/utils/money';
import { fromZonedInputValue, toZonedInputValue } from '../../../shared/utils/zoned-time';

@Component({
  selector: 'app-expense-form-page',
  imports: [ReactiveFormsModule, PhotoAttachment, EmptyState, Icon, TranslatePipe, MoneyPipe],
  templateUrl: './expense-form-page.html',
  styleUrl: './expense-form-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExpenseFormPage implements OnInit, HasUnsavedChanges {
  private readonly expenses = inject(ExpenseService);
  private readonly tripStore = inject(TripStore);
  private readonly context = inject(DriverContextService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly clock = inject(Clock);
  private readonly config = inject(APP_CONFIG);

  /** Route param when editing. */
  readonly expenseId = input<string | undefined>();
  /** Query params when creating from a trip or quick action. */
  readonly tripId = input<string | undefined>();
  readonly category = input<string | undefined>();

  /** With the backend, fuel counts as soon as it is sent: the office corrects it, not the driver. */
  protected readonly fuelIsFinal = !this.config.demoMode;
  /** Fuel and other expenses are kept apart: one already sent cannot turn into the other. */
  protected readonly categories = computed<readonly ExpenseCategory[]>(() => {
    const sent = this.existing()?.submittedAt ? this.existing() : null;
    return sent ? EXPENSE_CATEGORIES.filter((category) => (category === 'fuel') === (sent.category === 'fuel')) : EXPENSE_CATEGORIES;
  });
  protected readonly currencies = CURRENCY_CODES;
  protected readonly existing = signal<Expense | null>(null);
  protected readonly notEditable = signal(false);
  protected readonly receipt = signal<AttachmentRef[]>([]);
  protected readonly attempted = signal(false);
  protected readonly busy = signal<'draft' | 'submit' | null>(null);
  private saved = false;

  protected readonly form = inject(FormBuilder).group({
    category: [null as ExpenseCategory | null],
    tripId: [null as string | null],
    amount: [null as number | null],
    currency: ['MZN' as CurrencyCode | null],
    transactionDate: [''],
    supplier: [''],
    description: [''],
    odometerKm: [null as number | null],
    litres: [null as number | null],
    pricePerLitre: [null as number | null],
    station: [''],
    fullTank: [true],
  });

  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  protected readonly isFuel = computed(() => this.value().category === 'fuel');
  protected readonly selectableTrips = computed(() =>
    this.tripStore
      .trips()
      .filter((trip) => !CLOSED_TRIP_STATUSES.includes(trip.status) || trip.id === this.value().tripId || trip.status === 'completed')
      .sort((a, b) => b.plannedDeparture.localeCompare(a.plannedDeparture))
      .slice(0, 12),
  );
  protected readonly validation = computed<ExpenseValidation>(() =>
    validateExpense(this.toInput(), this.clock.now(), this.config.anomalies.receiptRequiredAboveMinor),
  );
  protected readonly suggestedTotal = computed(() => {
    const { litres, pricePerLitre, currency } = this.value();
    if (!this.isFuel() || !litres || !pricePerLitre || !currency) {
      return null;
    }
    return { amountMinor: toMinorUnits(litres * pricePerLitre), currency };
  });

  ngOnInit(): void {
    void this.initialise();
  }

  hasUnsavedChanges(): boolean {
    return !this.saved && (this.form.dirty || this.receipt().length !== (this.existing()?.receipt ? 1 : 0));
  }

  protected categoryKey(category: ExpenseCategory): TranslationKey {
    return `expenses.categories.${category}`;
  }

  protected warningKey(warning: ExpenseWarningCode): TranslationKey {
    return `expenses.warnings.${warning}`;
  }

  protected error(field: ExpenseField): TranslationKey | null {
    const code = this.validation().errors[field];
    return this.attempted() && code ? `expenses.errors.${code}` : null;
  }

  protected applySuggestedTotal(): void {
    const total = this.suggestedTotal();
    if (total) {
      this.form.controls.amount.setValue(toMajorUnits(total.amountMinor));
      this.form.markAsDirty();
    }
  }

  protected async save(submit: boolean): Promise<void> {
    this.attempted.set(true);
    if (!this.validation().valid || this.busy()) {
      this.toast.show('expenses.form.fixErrors', 'warning');
      return;
    }
    const input = this.toDraftInput();
    if (submit && input.category === 'fuel' && !input.vehicleId) {
      this.toast.show('expenses.form.fuelNeedsTrip', 'warning');
      return;
    }
    this.busy.set(submit ? 'submit' : 'draft');
    try {
      const draft = await this.expenses.saveDraft(input, this.existing());
      const result = submit ? await this.expenses.submit(draft) : draft;
      this.saved = true;
      this.toast.show(submit ? 'expenses.toasts.submitted' : 'expenses.toasts.draftSaved', 'success');
      await this.router.navigate(['/expenses', result.id], { replaceUrl: true });
    } catch {
      this.toast.show('common.errors.actionFailed', 'danger');
    } finally {
      this.busy.set(null);
    }
  }

  private async initialise(): Promise<void> {
    const id = this.expenseId();
    const now = toZonedInputValue(this.clock.now(), this.config.timeZone);
    const defaultCurrency = this.context.organization()?.defaultCurrency ?? 'MZN';

    if (id) {
      const expense = await this.expenses.getById(id);
      if (!expense || !canEditExpense(expense.status)) {
        this.notEditable.set(true);
        return;
      }
      this.existing.set(expense);
      this.receipt.set(expense.receipt ? [expense.receipt] : []);
      this.form.reset({
        category: expense.category,
        tripId: expense.tripId,
        amount: toMajorUnits(expense.amount.amountMinor),
        currency: expense.amount.currency,
        transactionDate: toZonedInputValue(expense.transactionDate, this.config.timeZone),
        supplier: expense.supplier,
        description: expense.description,
        odometerKm: expense.odometerKm,
        litres: expense.fuel?.litres ?? null,
        pricePerLitre: expense.fuel ? toMajorUnits(expense.fuel.pricePerLitre.amountMinor) : null,
        station: expense.fuel?.station ?? '',
        fullTank: expense.fuel?.fullTank ?? true,
      });
      return;
    }

    const category = (EXPENSE_CATEGORIES as readonly string[]).includes(this.category() ?? '') ? (this.category() as ExpenseCategory) : null;
    const tripId = this.tripId() ?? this.tripStore.activeTrip()?.id ?? null;
    this.form.reset({ category, tripId, currency: defaultCurrency, transactionDate: now, amount: null, supplier: '', description: '', odometerKm: null, litres: null, pricePerLitre: null, station: '', fullTank: true });
  }

  private toInput() {
    const v = this.value();
    return {
      category: v.category ?? null,
      amount: v.amount ?? null,
      currency: v.currency ?? null,
      transactionDate: v.transactionDate ? fromZonedInputValue(v.transactionDate, this.config.timeZone) : null,
      supplier: v.supplier ?? '',
      description: v.description ?? '',
      odometerKm: v.odometerKm ?? null,
      litres: v.category === 'fuel' ? (v.litres ?? null) : null,
      pricePerLitre: v.category === 'fuel' ? (v.pricePerLitre ?? null) : null,
      hasReceipt: this.receipt().length > 0,
    };
  }

  private toDraftInput(): ExpenseDraftInput {
    const v = this.form.getRawValue();
    const trip = v.tripId ? this.tripStore.byId(v.tripId) : null;
    const vehicleId = trip?.vehicleId ?? this.context.driver()?.assignedVehicleId ?? this.existing()?.vehicleId ?? '';
    const receipt = this.receipt()[0];
    return {
      ...this.toInput(),
      tripId: v.tripId ?? null,
      vehicleId,
      station: v.station ?? '',
      fullTank: v.fullTank ?? true,
      receipt: receipt ? ({ ...receipt, kind: 'receipt' } as ExpenseAttachment) : null,
    };
  }
}
