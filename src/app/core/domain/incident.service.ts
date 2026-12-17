import { inject, Injectable, signal } from '@angular/core';
import { IncidentRepository } from '../../data-access/repositories/incident.repository';
import { TripRepository } from '../../data-access/repositories/trip.repository';
import { DomainRuleError } from '../../shared/utils/errors';
import { newId } from '../../shared/utils/id';
import { SessionStore } from '../auth/session-store';
import { TripLocationService } from '../gps/trip-location.service';
import { AttachmentRef } from '../models/attachment-ref';
import { Incident, IncidentSeverity, IncidentType } from '../models/incident';
import { Inspection } from '../models/inspection';
import { InspectionItem } from '../models/inspection-item';
import { TRIP_TRANSITIONS } from './trip-state-machine';
import { Clock } from '../services/clock';
import { SyncQueueService } from '../sync/sync-queue.service';
import { TripWorkflowService } from './trip-workflow.service';

export interface IncidentInput {
  tripId: string | null;
  vehicleId: string;
  type: IncidentType;
  severity: IncidentSeverity;
  description: string;
  immediateAction: string;
  occurredAt: string;
  locationNote: string;
  photos: AttachmentRef[];
  /** The vehicle cannot continue: moves an active trip to "incident reported". */
  stopsTrip: boolean;
  assistantUsed: boolean;
}

export type IncidentIssueCode = 'descriptionRequired' | 'occurredInFuture' | 'vehicleRequired';

export function validateIncident(input: IncidentInput, now: Date): IncidentIssueCode[] {
  const issues: IncidentIssueCode[] = [];
  if (input.description.trim().length < 10) {
    issues.push('descriptionRequired');
  }
  if (!input.vehicleId) {
    issues.push('vehicleRequired');
  }
  if (Date.parse(input.occurredAt) > now.getTime() + 5 * 60_000) {
    issues.push('occurredInFuture');
  }
  return issues;
}

@Injectable({ providedIn: 'root' })
export class IncidentService {
  private readonly repository = inject(IncidentRepository);
  private readonly trips = inject(TripRepository);
  private readonly workflow = inject(TripWorkflowService);
  private readonly location = inject(TripLocationService);
  private readonly queue = inject(SyncQueueService);
  private readonly sessions = inject(SessionStore);
  private readonly clock = inject(Clock);

  readonly incidents = signal<Incident[]>([]);

  async load(options: { force?: boolean } = {}): Promise<void> {
    await this.repository.refresh(options.force);
    this.incidents.set(await this.repository.listMine());
  }

  async report(input: IncidentInput): Promise<Incident> {
    const issues = validateIncident(input, this.clock.now());
    if (issues.length) {
      throw new DomainRuleError(issues);
    }
    const session = this.sessions.require();
    const now = this.clock.nowIso();
    const location = await this.location.captureForEvent(input.locationNote);
    const trip = input.tripId ? await this.trips.getById(input.tripId) : null;
    const stopsTrip = input.stopsTrip && trip !== null && TRIP_TRANSITIONS.reportIncident.from.includes(trip.status);
    const incident: Incident = {
      id: newId('inc'),
      organizationId: session.organizationId,
      tripId: input.tripId,
      vehicleId: input.vehicleId,
      driverId: session.driverId,
      type: input.type,
      severity: input.severity,
      description: input.description.trim(),
      immediateAction: input.immediateAction.trim(),
      occurredAt: input.occurredAt,
      location,
      photos: input.photos,
      status: 'open',
      source: 'driver',
      inspectionId: null,
      stopsTrip,
      assistantUsed: input.assistantUsed,
      createdAt: now,
      updatedAt: now,
      version: 0,
    };
    const saved = await this.persist(incident);

    if (stopsTrip) {
      await this.workflow.perform(trip.id, 'reportIncident', {
        note: incident.description,
        reasonCode: incident.type,
        relatedEntityId: incident.id,
        locationNote: input.locationNote,
      });
    } else if (trip) {
      await this.workflow.recordEvent(trip.id, 'incidentReported', { note: incident.description, reasonCode: incident.type, relatedEntityId: incident.id }, location);
    }
    return saved;
  }

  /**
   * Safety-critical inspection failures always create an incident for the operations team, under
   * the id the inspection already names. The photos stay with the inspection.
   */
  async createFromInspection(inspection: Inspection & { incidentId: string }, failures: readonly InspectionItem[], describe: (items: readonly InspectionItem[]) => string): Promise<Incident> {
    const now = this.clock.nowIso();
    const incident: Incident = {
      id: inspection.incidentId,
      organizationId: inspection.organizationId,
      tripId: inspection.tripId,
      vehicleId: inspection.vehicleId,
      driverId: inspection.driverId,
      type: 'safetyIssue',
      severity: 'high',
      description: describe(failures),
      immediateAction: '',
      occurredAt: inspection.submittedAt ?? now,
      location: { source: 'none' },
      photos: [],
      status: 'open',
      source: 'inspection',
      inspectionId: inspection.id,
      assistantUsed: false,
      createdAt: now,
      updatedAt: now,
      version: 0,
    };
    return this.persist(incident);
  }

  private async persist(incident: Incident): Promise<Incident> {
    const saved = await this.repository.save({ ...incident, version: 0 }, null);
    await this.queue.enqueue({ entityType: 'incident', entityId: saved.id, operationType: 'create', payload: saved, baseVersion: null, operationId: `op-${saved.id}` });
    this.incidents.update((list) => [saved, ...list]);
    return saved;
  }
}
