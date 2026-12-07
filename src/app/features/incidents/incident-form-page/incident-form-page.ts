import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AiAssistantService } from '../../../core/ai/ai-assistant.service';
import { IncidentDraft } from '../../../core/ai/ai-provider';
import { APP_CONFIG } from '../../../core/config/app-config';
import { IncidentIssueCode, IncidentService, validateIncident } from '../../../core/domain/incident.service';
import { TRIP_TRANSITIONS } from '../../../core/domain/trip-state-machine';
import { HasUnsavedChanges } from '../../../core/guards/auth.guards';
import { LocationService } from '../../../core/gps/location-service';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { AttachmentRef } from '../../../core/models/attachment-ref';
import { INCIDENT_SEVERITIES, INCIDENT_TYPES, IncidentSeverity, IncidentType } from '../../../core/models/incident';
import { CLOSED_TRIP_STATUSES } from '../../../core/models/trip-status';
import { Clock } from '../../../core/services/clock';
import { ConnectivityService } from '../../../core/services/connectivity.service';
import { DriverContextService } from '../../../core/services/driver-context.service';
import { ToastService } from '../../../core/services/toast.service';
import { TripStore } from '../../../core/services/trip-store.service';
import { EmergencyContactCard } from '../../../shared/components/emergency-contact-card/emergency-contact-card';
import { Icon } from '../../../shared/components/icon/icon';
import { LocationEvidenceField } from '../../../shared/components/location-evidence-field/location-evidence-field';
import { PhotoAttachment } from '../../../shared/components/photo-attachment/photo-attachment';
import { PrimaryActionButton } from '../../../shared/components/primary-action-button/primary-action-button';
import { TranslateDynamicPipe, TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { fromZonedInputValue, toZonedInputValue } from '../../../shared/utils/zoned-time';

@Component({
  selector: 'app-incident-form-page',
  imports: [ReactiveFormsModule, Icon, PhotoAttachment, LocationEvidenceField, EmergencyContactCard, PrimaryActionButton, TranslatePipe, TranslateDynamicPipe],
  templateUrl: './incident-form-page.html',
  styleUrl: './incident-form-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IncidentFormPage implements OnInit, HasUnsavedChanges {
  private readonly incidents = inject(IncidentService);
  private readonly tripStore = inject(TripStore);
  private readonly context = inject(DriverContextService);
  private readonly location = inject(LocationService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly clock = inject(Clock);
  private readonly config = inject(APP_CONFIG);
  protected readonly connectivity = inject(ConnectivityService);
  protected readonly ai = inject(AiAssistantService);

  readonly tripId = input<string | undefined>();
  readonly type = input<string | undefined>();

  protected readonly types = INCIDENT_TYPES;
  protected readonly severities = INCIDENT_SEVERITIES;
  protected readonly photos = signal<AttachmentRef[]>([]);
  protected readonly locationNote = signal('');
  protected readonly attempted = signal(false);
  protected readonly busy = signal(false);
  protected readonly assisting = signal(false);
  protected readonly draft = signal<IncidentDraft | null>(null);
  private usedAssistant = false;
  private saved = false;

  protected readonly form = inject(FormBuilder).nonNullable.group({
    tripId: [''],
    type: ['breakdown' as IncidentType],
    severity: ['medium' as IncidentSeverity],
    occurredAt: [''],
    description: [''],
    immediateAction: [''],
    stopsTrip: [true],
  });
  protected readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  protected readonly trips = computed(() => this.tripStore.trips().filter((trip) => !CLOSED_TRIP_STATUSES.includes(trip.status)));
  protected readonly selectedTrip = computed(() => (this.value().tripId ? this.tripStore.byId(this.value().tripId!) : null));
  protected readonly canStopTrip = computed(() => {
    const trip = this.selectedTrip();
    return trip !== null && TRIP_TRANSITIONS.reportIncident.from.includes(trip.status);
  });
  protected readonly issues = computed<IncidentIssueCode[]>(() => validateIncident(this.toInput(), this.clock.now()));

  ngOnInit(): void {
    const tripId = this.tripId() ?? this.tripStore.activeTrip()?.id ?? '';
    const type = (INCIDENT_TYPES as readonly string[]).includes(this.type() ?? '') ? (this.type() as IncidentType) : 'breakdown';
    this.form.reset({
      tripId,
      type,
      severity: 'medium',
      occurredAt: toZonedInputValue(this.clock.now(), this.config.timeZone),
      description: '',
      immediateAction: '',
      stopsTrip: type === 'breakdown' || type === 'accident',
    });
  }

  hasUnsavedChanges(): boolean {
    return !this.saved && (this.form.dirty || this.photos().length > 0);
  }

  protected typeKey(type: IncidentType): TranslationKey {
    return `incidents.types.${type}`;
  }

  protected severityKey(severity: IncidentSeverity): TranslationKey {
    return `incidents.severities.${severity}`;
  }

  protected issueKey(issue: IncidentIssueCode): TranslationKey {
    return `incidents.issues.${issue}`;
  }

  protected hasIssue(issue: IncidentIssueCode): boolean {
    return this.attempted() && this.issues().includes(issue);
  }

  /** Builds a structured draft from the driver's own words. Nothing is applied without review. */
  protected async assist(): Promise<void> {
    const text = this.form.controls.description.value;
    if (text.trim().length < 5) {
      this.toast.show('ai.incident.needText', 'info');
      return;
    }
    this.assisting.set(true);
    try {
      const trip = this.selectedTrip();
      this.draft.set(
        await this.ai.draftIncident({
          text,
          tripReference: trip?.reference ?? null,
          vehicleRegistration: trip ? this.context.registrationOf(trip.vehicleId) : null,
          hasLocation: this.location.permission() === 'granted' || this.locationNote().trim().length > 0,
          immediateAction: this.form.controls.immediateAction.value,
          photoCount: this.photos().length,
        }),
      );
    } finally {
      this.assisting.set(false);
    }
  }

  protected applyDraft(part: 'description' | 'type' | 'severity'): void {
    const draft = this.draft();
    if (!draft) {
      return;
    }
    if (part === 'description') {
      this.form.controls.description.setValue(draft.description);
    } else if (part === 'type' && draft.suggestedType) {
      this.form.controls.type.setValue(draft.suggestedType);
    } else if (part === 'severity' && draft.suggestedSeverity) {
      this.form.controls.severity.setValue(draft.suggestedSeverity);
    }
    this.form.markAsDirty();
    this.usedAssistant = true;
  }

  protected async submit(): Promise<void> {
    this.attempted.set(true);
    if (this.issues().length || this.busy()) {
      this.toast.show('incidents.form.fixIssues', 'warning');
      return;
    }
    this.busy.set(true);
    try {
      const incident = await this.incidents.report(this.toInput());
      this.saved = true;
      this.toast.show(this.connectivity.online() ? 'incidents.toasts.saved' : 'incidents.toasts.savedOffline', this.connectivity.online() ? 'success' : 'warning');
      await this.router.navigate(['/incidents', incident.id], { replaceUrl: true });
    } catch {
      this.toast.show('common.errors.actionFailed', 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  private toInput() {
    const v = this.value();
    const trip = this.selectedTrip();
    return {
      tripId: trip?.id ?? null,
      vehicleId: trip?.vehicleId ?? this.context.driver()?.assignedVehicleId ?? '',
      type: v.type ?? 'other',
      severity: v.severity ?? 'medium',
      description: v.description ?? '',
      immediateAction: v.immediateAction ?? '',
      occurredAt: (v.occurredAt && fromZonedInputValue(v.occurredAt, this.config.timeZone)) || this.clock.nowIso(),
      locationNote: this.locationNote(),
      photos: this.photos(),
      stopsTrip: (v.stopsTrip ?? false) && this.canStopTrip(),
      assistantUsed: this.usedAssistant,
    };
  }
}
