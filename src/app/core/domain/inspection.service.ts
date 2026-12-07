import { inject, Injectable } from '@angular/core';
import { InspectionRepository } from '../../data-access/repositories/inspection.repository';
import { TripRepository } from '../../data-access/repositories/trip.repository';
import { DomainRuleError } from '../../shared/utils/errors';
import { newId } from '../../shared/utils/id';
import { SessionStore } from '../auth/session-store';
import { DEFAULT_INSPECTION_TEMPLATE } from '../config/inspection-template';
import { TranslationService } from '../i18n/translation.service';
import { Inspection } from '../models/inspection';
import { InspectionItem } from '../models/inspection-item';
import { Trip } from '../models/trip';
import { Clock } from '../services/clock';
import { SyncQueueService } from '../sync/sync-queue.service';
import { IncidentService } from './incident.service';
import { buildChecklist, safetyCriticalFailures, validateInspection } from './inspection-rules';
import { TRIP_TRANSITIONS } from './trip-state-machine';
import { TripWorkflowService } from './trip-workflow.service';

export interface InspectionSubmission {
  inspection: Inspection;
  safetyFailures: InspectionItem[];
  incidentId: string | null;
}

@Injectable({ providedIn: 'root' })
export class InspectionService {
  private readonly repository = inject(InspectionRepository);
  private readonly trips = inject(TripRepository);
  private readonly incidents = inject(IncidentService);
  private readonly workflow = inject(TripWorkflowService);
  private readonly queue = inject(SyncQueueService);
  private readonly sessions = inject(SessionStore);
  private readonly clock = inject(Clock);
  private readonly i18n = inject(TranslationService);

  /** Returns the open draft for the trip, or creates one from the configured template. */
  async openDraft(trip: Trip): Promise<Inspection> {
    const existing = (await this.repository.listForTrip(trip.id)).find((i) => i.status === 'draft' && i.vehicleId === trip.vehicleId);
    if (existing) {
      return existing;
    }
    const session = this.sessions.require();
    const now = this.clock.nowIso();
    const draft: Inspection = {
      id: newId('insp'),
      organizationId: session.organizationId,
      tripId: trip.id,
      vehicleId: trip.vehicleId,
      trailerId: trip.trailerId,
      driverId: session.driverId,
      type: 'preTrip',
      startedAt: now,
      submittedAt: null,
      odometerKm: null,
      items: buildChecklist(DEFAULT_INSPECTION_TEMPLATE, trip.trailerId !== null),
      generalNotes: '',
      status: 'draft',
      hasSafetyCriticalFailure: false,
      incidentId: null,
      createdAt: now,
      updatedAt: now,
      version: 0,
    };
    return this.repository.save(draft, null);
  }

  /** Persists work in progress on the device (drafts are not queued for sync). */
  async saveDraft(inspection: Inspection): Promise<Inspection> {
    if (inspection.status !== 'draft') {
      throw new DomainRuleError(['inspectionNotEditable']);
    }
    return this.repository.save({ ...inspection, updatedAt: this.clock.nowIso() }, inspection.version);
  }

  async submit(inspection: Inspection): Promise<InspectionSubmission> {
    if (inspection.status !== 'draft') {
      throw new DomainRuleError(['inspectionNotEditable']);
    }
    const issues = validateInspection(inspection);
    if (issues.length) {
      throw new DomainRuleError(issues.map((issue) => issue.code));
    }
    const now = this.clock.nowIso();
    const failures = safetyCriticalFailures(inspection.items);
    let submitted: Inspection = await this.repository.save(
      {
        ...inspection,
        status: 'submitted',
        submittedAt: now,
        updatedAt: now,
        hasSafetyCriticalFailure: failures.length > 0,
      },
      inspection.version,
    );

    let incidentId: string | null = null;
    if (failures.length > 0) {
      const incident = await this.incidents.createFromInspection(submitted, failures, (items) => this.describeFailures(items));
      incidentId = incident.id;
      submitted = await this.repository.save({ ...submitted, incidentId }, submitted.version);
    }

    await this.queue.enqueue({
      entityType: 'inspection',
      entityId: submitted.id,
      operationType: 'create',
      payload: submitted,
      baseVersion: null,
      operationId: `op-submit-${submitted.id}`,
    });

    if (submitted.tripId) {
      const tripId = submitted.tripId;
      if (failures.length > 0) {
        await this.failTripIfPossible(tripId, submitted.id);
      } else {
        await this.workflow.recordEvent(tripId, 'inspectionSubmitted', { relatedEntityId: submitted.id });
      }
    }
    return { inspection: submitted, safetyFailures: failures, incidentId };
  }

  /** A safety-critical failure blocks departure: the trip moves to "inspection required". */
  private async failTripIfPossible(tripId: string, inspectionId: string): Promise<void> {
    const trip = await this.trips.getById(tripId);
    if (trip && TRIP_TRANSITIONS.failInspection.from.includes(trip.status)) {
      await this.workflow.perform(tripId, 'failInspection', { relatedEntityId: inspectionId });
    } else if (trip) {
      await this.workflow.recordEvent(tripId, 'inspectionFailed', { relatedEntityId: inspectionId });
    }
  }

  /** Human-readable incident description in the current language, listing failed items. */
  private describeFailures(items: readonly InspectionItem[]): string {
    const names = items.map((item) => {
      const label = this.i18n.translate(`inspection.items.${item.code}`);
      return item.notes.trim() ? `${label} — ${item.notes.trim()}` : label;
    });
    return this.i18n.t('inspection.autoIncidentDescription', { items: names.join('; ') });
  }
}
