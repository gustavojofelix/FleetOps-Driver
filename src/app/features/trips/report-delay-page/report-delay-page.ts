import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { TRIP_TRANSITIONS } from '../../../core/domain/trip-state-machine';
import { TripWorkflowService } from '../../../core/domain/trip-workflow.service';
import { HasUnsavedChanges } from '../../../core/guards/auth.guards';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { DELAY_REASON_CODES, DelayReasonCode } from '../../../core/models/trip-event';
import { ToastService } from '../../../core/services/toast.service';
import { TripStore } from '../../../core/services/trip-store.service';
import { LocationEvidenceField } from '../../../shared/components/location-evidence-field/location-evidence-field';
import { PrimaryActionButton } from '../../../shared/components/primary-action-button/primary-action-button';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-report-delay-page',
  imports: [ReactiveFormsModule, LocationEvidenceField, PrimaryActionButton, TranslatePipe],
  templateUrl: './report-delay-page.html',
  styleUrl: './report-delay-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReportDelayPage implements HasUnsavedChanges {
  private readonly workflow = inject(TripWorkflowService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly store = inject(TripStore);

  readonly tripId = input.required<string>();

  protected readonly reasons = DELAY_REASON_CODES;
  protected readonly form = inject(FormBuilder).group({
    reason: this.formNullable<DelayReasonCode>(),
    expectedMinutes: [null as number | null, [Validators.min(5), Validators.max(2880)]],
    note: ['', [Validators.maxLength(500)]],
  });
  protected readonly locationNote = signal('');
  protected readonly busy = signal(false);
  protected readonly submitted = signal(false);
  private saved = false;

  protected reasonKey(code: DelayReasonCode): TranslationKey {
    return `trips.delayReasons.${code}`;
  }

  protected canReport(): boolean {
    const trip = this.store.byId(this.tripId());
    return trip !== null && TRIP_TRANSITIONS.reportDelay.from.includes(trip.status);
  }

  hasUnsavedChanges(): boolean {
    return !this.saved && (this.form.dirty || this.locationNote().trim().length > 0);
  }

  protected async submit(): Promise<void> {
    this.submitted.set(true);
    if (this.form.invalid || this.busy()) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    try {
      const value = this.form.getRawValue();
      await this.workflow.perform(this.tripId(), 'reportDelay', {
        reasonCode: value.reason,
        expectedDelayMinutes: value.expectedMinutes,
        note: value.note,
        locationNote: this.locationNote(),
      });
      this.saved = true;
      this.toast.show('trips.toasts.delayReported', 'success');
      await this.router.navigate(['/trips', this.tripId()]);
    } catch {
      this.toast.show('trips.blocked.invalidStatus', 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  protected invalid(control: 'reason' | 'expectedMinutes'): boolean {
    const field = this.form.controls[control];
    return field.invalid && (field.touched || this.submitted());
  }

  private formNullable<T>() {
    return [null as T | null, Validators.required];
  }
}
