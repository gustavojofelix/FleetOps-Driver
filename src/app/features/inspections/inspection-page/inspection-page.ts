import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { InspectionService, InspectionSubmission } from '../../../core/domain/inspection.service';
import { InspectionIssue, safetyCriticalFailures, validateInspection } from '../../../core/domain/inspection-rules';
import { HasUnsavedChanges } from '../../../core/guards/auth.guards';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { Inspection } from '../../../core/models/inspection';
import { InspectionItem } from '../../../core/models/inspection-item';
import { Trip } from '../../../core/models/trip';
import { DialogService } from '../../../core/services/dialog.service';
import { DriverContextService } from '../../../core/services/driver-context.service';
import { ToastService } from '../../../core/services/toast.service';
import { TripRepository } from '../../../data-access/repositories/trip.repository';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { Icon } from '../../../shared/components/icon/icon';
import { LoadingState } from '../../../shared/components/loading-state/loading-state';
import { PrimaryActionButton } from '../../../shared/components/primary-action-button/primary-action-button';
import { SyncStateBadge } from '../../../shared/components/sync-state-badge/sync-state-badge';
import { AppDatePipe } from '../../../shared/pipes/format.pipes';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { InspectionChecklist } from '../components/inspection-checklist/inspection-checklist';

const AUTOSAVE_DELAY_MS = 800;

@Component({
  selector: 'app-inspection-page',
  imports: [RouterLink, InspectionChecklist, PrimaryActionButton, SyncStateBadge, LoadingState, EmptyState, Icon, TranslatePipe, AppDatePipe],
  templateUrl: './inspection-page.html',
  styleUrl: './inspection-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InspectionPage implements HasUnsavedChanges {
  private readonly trips = inject(TripRepository);
  private readonly inspections = inject(InspectionService);
  private readonly dialogs = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  protected readonly context = inject(DriverContextService);

  readonly tripId = input.required<string>();

  protected readonly trip = signal<Trip | null>(null);
  protected readonly draft = signal<Inspection | null>(null);
  protected readonly result = signal<InspectionSubmission | null>(null);
  protected readonly loading = signal(true);
  protected readonly issues = signal<InspectionIssue[]>([]);
  protected readonly submitting = signal(false);
  protected readonly saveState = signal<'idle' | 'saving' | 'saved' | 'error'>('idle');

  private autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  /** Edit revision vs. last persisted revision; saves are serialised so versions never collide. */
  private revision = 0;
  private savedRevision = 0;
  private inFlight: Promise<void> | null = null;

  protected readonly failures = computed(() => safetyCriticalFailures(this.draft()?.items ?? []));
  protected readonly odometerIssue = computed(() => this.issues().find((issue) => issue.itemCode === null) ?? null);
  protected readonly canInspect = computed(() => {
    const trip = this.trip();
    return trip !== null && ['assigned', 'accepted', 'inspectionRequired', 'readyToDepart'].includes(trip.status);
  });

  constructor() {
    effect(() => {
      void this.load(this.tripId());
    });
  }

  hasUnsavedChanges(): boolean {
    // Drafts autosave on the device; only edits not yet persisted are at risk.
    return this.revision !== this.savedRevision;
  }

  protected issueKey(issue: InspectionIssue): TranslationKey {
    return `inspection.issues.${issue.code}`;
  }

  protected onItemChange(item: InspectionItem): void {
    this.patch((draft) => ({ ...draft, items: draft.items.map((candidate) => (candidate.code === item.code ? item : candidate)) }));
  }

  protected onOdometer(event: Event): void {
    const value = (event.target as HTMLInputElement).valueAsNumber;
    this.patch((draft) => ({ ...draft, odometerKm: Number.isFinite(value) ? value : null }));
  }

  protected onNotes(event: Event): void {
    const value = (event.target as HTMLTextAreaElement).value;
    this.patch((draft) => ({ ...draft, generalNotes: value }));
  }

  protected async submit(): Promise<void> {
    const draft = this.draft();
    if (!draft || this.submitting()) {
      return;
    }
    const issues = validateInspection(draft);
    this.issues.set(issues);
    if (issues.length) {
      this.toast.show('inspection.fixIssues', 'warning', { count: issues.length });
      return;
    }
    if (this.failures().length > 0) {
      const confirmed = await this.dialogs.confirm({
        titleKey: 'inspection.confirmFailure.title',
        messageKey: 'inspection.confirmFailure.message',
        params: { count: this.failures().length },
        confirmKey: 'inspection.confirmFailure.confirm',
        tone: 'danger',
      });
      if (!confirmed) {
        return;
      }
    }
    this.submitting.set(true);
    try {
      await this.flushAutosave();
      const current = this.draft()!;
      const submission = await this.inspections.submit(current);
      this.savedRevision = this.revision;
      this.result.set(submission);
      this.draft.set(submission.inspection);
      this.toast.show(submission.safetyFailures.length ? 'inspection.toasts.submittedWithFailure' : 'inspection.toasts.submitted', submission.safetyFailures.length ? 'warning' : 'success');
    } catch {
      this.toast.show('common.errors.actionFailed', 'danger');
    } finally {
      this.submitting.set(false);
    }
  }

  protected backToTrip(): void {
    void this.router.navigate(['/trips', this.tripId()]);
  }

  private patch(update: (draft: Inspection) => Inspection): void {
    const draft = this.draft();
    if (!draft || draft.status !== 'draft') {
      return;
    }
    this.draft.set(update(draft));
    this.revision++;
    if (this.issues().length) {
      this.issues.set(validateInspection(this.draft()!));
    }
    this.scheduleAutosave();
  }

  private scheduleAutosave(): void {
    if (this.autosaveTimer) {
      clearTimeout(this.autosaveTimer);
    }
    this.saveState.set('saving');
    this.autosaveTimer = setTimeout(() => void this.flushAutosave(), AUTOSAVE_DELAY_MS);
  }

  private async flushAutosave(): Promise<void> {
    if (this.autosaveTimer) {
      clearTimeout(this.autosaveTimer);
      this.autosaveTimer = null;
    }
    while (this.inFlight) {
      await this.inFlight;
    }
    const draft = this.draft();
    if (!draft || draft.status !== 'draft' || this.revision === this.savedRevision) {
      return;
    }
    const revision = this.revision;
    this.inFlight = (async () => {
      try {
        const saved = await this.inspections.saveDraft(draft);
        // Keep any edits made while saving; only adopt the new version number.
        this.draft.update((current) => (current ? { ...current, version: saved.version } : current));
        this.savedRevision = revision;
        this.saveState.set(this.revision === revision ? 'saved' : 'saving');
      } catch {
        this.saveState.set('error');
      }
    })();
    await this.inFlight;
    this.inFlight = null;
  }

  private async load(tripId: string): Promise<void> {
    this.loading.set(true);
    try {
      const trip = await this.trips.getById(tripId);
      this.trip.set(trip);
      if (trip && ['assigned', 'accepted', 'inspectionRequired', 'readyToDepart'].includes(trip.status)) {
        this.draft.set(await this.inspections.openDraft(trip));
      }
    } finally {
      this.loading.set(false);
    }
  }
}
