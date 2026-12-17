import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { APP_CONFIG } from '../../../core/config/app-config';
import { DeliveryIssue, shortfall, suggestOutcome, validateDelivery } from '../../../core/domain/delivery-rules';
import { DeliveryService } from '../../../core/domain/delivery.service';
import { HasUnsavedChanges } from '../../../core/guards/auth.guards';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { AttachmentRef } from '../../../core/models/attachment-ref';
import { DELIVERY_FAILURE_REASONS, DeliveryFailureReason, DeliveryOutcome } from '../../../core/models/delivery-confirmation';
import { DeliveryLine } from '../../../core/models/delivery-line';
import { Trip } from '../../../core/models/trip';
import { DialogService } from '../../../core/services/dialog.service';
import { ToastService } from '../../../core/services/toast.service';
import { TripRepository } from '../../../data-access/repositories/trip.repository';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { Icon } from '../../../shared/components/icon/icon';
import { LoadingState } from '../../../shared/components/loading-state/loading-state';
import { LocationEvidenceField } from '../../../shared/components/location-evidence-field/location-evidence-field';
import { PhotoAttachment } from '../../../shared/components/photo-attachment/photo-attachment';
import { PrimaryActionButton } from '../../../shared/components/primary-action-button/primary-action-button';
import { SignatureCapture } from '../../../shared/components/signature-capture/signature-capture';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { DomainRuleError } from '../../../shared/utils/errors';

const OUTCOMES: readonly { value: DeliveryOutcome; labelKey: TranslationKey }[] = [
  { value: 'full', labelKey: 'delivery.outcomes.full' },
  { value: 'partial', labelKey: 'delivery.outcomes.partial' },
  { value: 'failed', labelKey: 'delivery.outcomes.failed' },
];

@Component({
  selector: 'app-delivery-page',
  imports: [Icon, SignatureCapture, PhotoAttachment, LocationEvidenceField, PrimaryActionButton, EmptyState, LoadingState, TranslatePipe],
  templateUrl: './delivery-page.html',
  styleUrl: './delivery-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DeliveryPage implements HasUnsavedChanges {
  private readonly trips = inject(TripRepository);
  private readonly deliveries = inject(DeliveryService);
  private readonly dialogs = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly requireSignature = inject(APP_CONFIG).trip.requireDeliverySignature;

  readonly tripId = input.required<string>();

  protected readonly outcomes = OUTCOMES;
  protected readonly failureReasons = DELIVERY_FAILURE_REASONS;
  protected readonly loading = signal(true);
  protected readonly trip = signal<Trip | null>(null);
  protected readonly available = signal(false);
  protected readonly outcome = signal<DeliveryOutcome>('full');
  protected readonly lines = signal<DeliveryLine[]>([]);
  protected readonly receiverName = signal('');
  protected readonly receiverRole = signal('');
  protected readonly notes = signal('');
  protected readonly failureReason = signal<DeliveryFailureReason | null>(null);
  protected readonly signature = signal<AttachmentRef | null>(null);
  protected readonly photos = signal<AttachmentRef[]>([]);
  protected readonly locationNote = signal('');
  protected readonly attempted = signal(false);
  protected readonly busy = signal(false);
  private touched = false;
  private saved = false;

  protected readonly issues = computed<DeliveryIssue[]>(() =>
    validateDelivery(
      {
        outcome: this.outcome(),
        receiverName: this.receiverName(),
        notes: this.notes(),
        lines: this.lines(),
        failureReason: this.failureReason(),
        hasSignature: this.signature() !== null,
      },
      this.requireSignature,
    ),
  );
  protected readonly suggested = computed(() => suggestOutcome(this.lines()));
  /** Without quantities, what is missing can only be described. */
  protected readonly notesRequired = computed(() => this.isFailed() || (this.outcome() === 'partial' && this.lines().length === 0));
  protected readonly isFailed = computed(() => this.outcome() === 'failed');

  constructor() {
    effect(() => {
      void this.load(this.tripId());
    });
  }

  hasUnsavedChanges(): boolean {
    return this.touched && !this.saved;
  }

  protected issue(code: DeliveryIssue['code'], lineId: string | null = null): boolean {
    return this.attempted() && this.issues().some((i) => i.code === code && (lineId === null || i.lineId === lineId));
  }

  protected issueKey(issue: DeliveryIssue): TranslationKey {
    return `delivery.issues.${issue.code}`;
  }

  protected reasonKey(reason: DeliveryFailureReason): TranslationKey {
    return `delivery.failureReasons.${reason}`;
  }

  /** Units neither delivered nor reported damaged. */
  protected shortfallOf(line: DeliveryLine): number {
    return Math.max(0, shortfall(line) - line.damagedQuantity);
  }

  protected setOutcome(outcome: DeliveryOutcome): void {
    this.outcome.set(outcome);
    this.touched = true;
  }

  protected updateLine(index: number, field: 'deliveredQuantity' | 'damagedQuantity' | 'remarks', event: Event): void {
    const target = event.target as HTMLInputElement;
    const value = field === 'remarks' ? target.value : Number.isFinite(target.valueAsNumber) ? Math.round(target.valueAsNumber) : 0;
    this.lines.update((lines) => lines.map((line, i) => (i === index ? { ...line, [field]: value } : line)));
    this.touched = true;
    // Keep the outcome consistent with quantities unless the driver chose "failed".
    if (this.outcome() !== 'failed') {
      this.outcome.set(this.suggested() === 'failed' ? 'partial' : this.suggested());
    }
  }

  protected setText(target: 'receiverName' | 'receiverRole' | 'notes', event: Event): void {
    this[target].set((event.target as HTMLInputElement | HTMLTextAreaElement).value);
    this.touched = true;
  }

  protected setFailureReason(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as DeliveryFailureReason;
    this.failureReason.set(value || null);
    this.touched = true;
  }

  protected async submit(): Promise<void> {
    this.attempted.set(true);
    const trip = this.trip();
    if (!trip || this.busy()) {
      return;
    }
    if (this.issues().length) {
      this.toast.show('delivery.fixIssues', 'warning');
      return;
    }
    const confirmed = await this.dialogs.confirm({
      titleKey: 'delivery.confirmDialog.title',
      messageKey: this.isFailed() ? 'delivery.confirmDialog.failedMessage' : 'delivery.confirmDialog.message',
      confirmKey: this.isFailed() ? 'delivery.recordFailure' : 'delivery.confirm',
      tone: this.isFailed() ? 'danger' : 'default',
    });
    if (!confirmed) {
      return;
    }
    this.busy.set(true);
    try {
      await this.deliveries.submit(trip, {
        outcome: this.outcome(),
        receiverName: this.receiverName(),
        receiverRole: this.receiverRole(),
        notes: this.notes(),
        lines: this.lines(),
        failureReason: this.failureReason(),
        hasSignature: this.signature() !== null,
        signature: this.isFailed() ? null : this.signature(),
        photos: this.photos(),
        locationNote: this.locationNote(),
      });
      this.saved = true;
      this.toast.show(this.isFailed() ? 'delivery.toasts.failedRecorded' : 'delivery.toasts.confirmed', this.isFailed() ? 'warning' : 'success');
      await this.router.navigate(['/trips', trip.id]);
    } catch (error) {
      this.toast.show(error instanceof DomainRuleError ? 'delivery.fixIssues' : 'common.errors.actionFailed', 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  private async load(tripId: string): Promise<void> {
    this.loading.set(true);
    try {
      const trip = await this.trips.getById(tripId);
      this.trip.set(trip);
      if (trip) {
        this.available.set(await this.deliveries.canRecord(trip));
        this.lines.set(this.deliveries.initialLines(trip));
      }
    } finally {
      this.loading.set(false);
    }
  }
}
