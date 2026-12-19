import { inject, Injectable } from '@angular/core';
import { DeliveryRepository } from '../../data-access/repositories/delivery.repository';
import { InspectionRepository } from '../../data-access/repositories/inspection.repository';
import { TripRepository } from '../../data-access/repositories/trip.repository';
import { DomainRuleError } from '../../shared/utils/errors';
import { newId } from '../../shared/utils/id';
import { SessionStore } from '../auth/session-store';
import { APP_CONFIG } from '../config/app-config';
import { mayShareLocation, TripLocationService } from '../gps/trip-location.service';
import { EventLocation } from '../models/event-location';
import { DeclineReasonCode, Trip } from '../models/trip';
import { TripEvent, TripEventType } from '../models/trip-event';
import { ON_ROAD_TRIP_STATUSES } from '../models/trip-status';
import { TripTransitionPayload } from '../models/trip-transition';
import { Clock } from '../services/clock';
import { TripStore } from '../services/trip-store.service';
import { SyncQueueService } from '../sync/sync-queue.service';
import { TripInspectionState, tripInspectionState } from './inspection-rules';
import { entersException, evaluateTransition, TransitionCheck, TransitionContext, TripAction } from './trip-state-machine';

export interface TripActionInput {
  note?: string | null;
  reasonCode?: string | null;
  expectedDelayMinutes?: number | null;
  /** Free-text location used when GPS is unavailable or not permitted. */
  locationNote?: string | null;
  endOdometerKm?: number | null;
  relatedEntityId?: string | null;
}

const EVENT_FOR_ACTION: Record<TripAction, TripEventType> = {
  accept: 'accepted',
  requestDecline: 'declineRequested',
  failInspection: 'inspectionFailed',
  markReady: 'readyToDepart',
  depart: 'departed',
  reportDelay: 'delayReported',
  reportIncident: 'incidentReported',
  resume: 'resumed',
  arrive: 'arrived',
  confirmDelivery: 'delivered',
  recordFailedDelivery: 'deliveryFailed',
  complete: 'completed',
};

/** Actions whose events carry location evidence (when permission is already granted). */
const LOCATED_ACTIONS: ReadonlySet<TripAction> = new Set(['depart', 'reportDelay', 'reportIncident', 'arrive', 'confirmDelivery', 'recordFailedDelivery', 'resume']);

export type StopAction = 'arrive' | 'depart' | 'skip';

/**
 * Executes trip actions. Every status change goes through `evaluateTransition`; the UI
 * cannot set a status directly. Each change is saved locally, logged as an event and
 * queued for synchronisation as a single idempotent `transition` operation.
 */
@Injectable({ providedIn: 'root' })
export class TripWorkflowService {
  private readonly trips = inject(TripRepository);
  private readonly inspections = inject(InspectionRepository);
  private readonly deliveries = inject(DeliveryRepository);
  private readonly queue = inject(SyncQueueService);
  private readonly store = inject(TripStore);
  private readonly location = inject(TripLocationService);
  private readonly sessions = inject(SessionStore);
  private readonly clock = inject(Clock);
  private readonly config = inject(APP_CONFIG);

  async buildContext(trip: Trip, endOdometerKm: number | null = null): Promise<TransitionContext> {
    const [inspections, deliveries, myTrips] = await Promise.all([
      this.inspections.listForTrip(trip.id),
      this.deliveries.listForTrip(trip.id),
      this.trips.listMine(),
    ]);
    const inspectionState = tripInspectionState(trip, inspections);
    return {
      passedInspection: inspectionState.passed,
      unresolvedSafetyFailure: inspectionState.unresolvedSafetyFailure,
      otherTripOnRoad: myTrips.some((other) => other.id !== trip.id && ON_ROAD_TRIP_STATUSES.includes(other.status)),
      latestDelivery: deliveries[0] ?? null,
      endOdometerKm,
      prerequisites: this.config.trip,
      features: this.config.features,
    };
  }

  async inspectionState(trip: Trip): Promise<TripInspectionState> {
    return tripInspectionState(trip, await this.inspections.listForTrip(trip.id));
  }

  async check(trip: Trip, action: TripAction, endOdometerKm: number | null = null): Promise<TransitionCheck> {
    return evaluateTransition(trip, action, await this.buildContext(trip, endOdometerKm));
  }

  async perform(tripId: string, action: TripAction, input: TripActionInput = {}): Promise<Trip> {
    const trip = await this.requireTrip(tripId);
    const result = evaluateTransition(trip, action, await this.buildContext(trip, input.endOdometerKm ?? null));
    if (!result.allowed || !result.nextStatus) {
      throw new DomainRuleError(result.reasons);
    }

    const now = this.clock.nowIso();
    const next: Trip = { ...trip, status: result.nextStatus, updatedAt: now };

    if (entersException(action)) {
      // An incident while delayed: once it is over, the trip is on the road again.
      next.resumeStatus = trip.status === 'delayed' ? (trip.resumeStatus ?? 'inTransit') : trip.status;
    } else if (action === 'resume') {
      next.resumeStatus = null;
    }

    switch (action) {
      case 'accept':
        next.declineRequest = null;
        break;
      case 'requestDecline':
        next.declineRequest = {
          reasonCode: (input.reasonCode as DeclineReasonCode | null) ?? 'other',
          note: input.note?.trim() ?? '',
          requestedAt: now,
        };
        break;
      case 'depart':
        next.actualDeparture = now;
        next.stops = trip.stops.map((stop, index) =>
          index === 0 ? { ...stop, status: 'departed', actualArrival: stop.actualArrival ?? now, actualDeparture: now } : stop,
        );
        break;
      case 'arrive':
        next.actualArrival = now;
        next.stops = trip.stops.map((stop, index) => {
          if (index === trip.stops.length - 1) {
            return { ...stop, status: 'arrived', actualArrival: now };
          }
          // Stops that are not recorded one by one lie behind a trip that has arrived.
          return stop.status === 'pending' && !this.config.features.stopProgress ? { ...stop, status: 'departed' } : stop;
        });
        break;
      case 'complete':
        next.completedAt = now;
        next.endOdometerKm = input.endOdometerKm ?? null;
        next.stops = trip.stops.map((stop, index) =>
          index === trip.stops.length - 1 ? { ...stop, status: 'departed', actualDeparture: now } : stop,
        );
        break;
      default:
        break;
    }

    const location = LOCATED_ACTIONS.has(action) ? await this.location.captureForEvent(input.locationNote ?? null) : ({ source: 'none' } as const);
    const saved = await this.commit(trip, next, EVENT_FOR_ACTION[action], now, input, location, null, action);

    if (this.location.trackedTripId() === tripId && !mayShareLocation(saved)) {
      await this.location.stopTracking();
    }
    return saved;
  }

  /** Arrival/departure/skip at an intermediate stop while on the road. */
  async updateStop(tripId: string, stopId: string, stopAction: StopAction, input: TripActionInput = {}): Promise<Trip> {
    const trip = await this.requireTrip(tripId);
    const index = trip.stops.findIndex((stop) => stop.id === stopId);
    const stop = trip.stops[index];
    const isFinal = index === trip.stops.length - 1;
    const onRoad = trip.status === 'inTransit' || trip.status === 'delayed';
    const allowed =
      stop &&
      onRoad &&
      index > 0 &&
      !isFinal &&
      ((stopAction === 'arrive' && stop.status === 'pending') ||
        (stopAction === 'depart' && stop.status === 'arrived') ||
        (stopAction === 'skip' && stop.status === 'pending' && (input.note?.trim().length ?? 0) >= 3));
    if (!allowed) {
      throw new DomainRuleError(['invalidStatus']);
    }

    const now = this.clock.nowIso();
    const updatedStop =
      stopAction === 'arrive'
        ? { ...stop, status: 'arrived' as const, actualArrival: now }
        : stopAction === 'depart'
          ? { ...stop, status: 'departed' as const, actualDeparture: now }
          : { ...stop, status: 'skipped' as const };
    const next: Trip = { ...trip, updatedAt: now, stops: trip.stops.map((s) => (s.id === stopId ? updatedStop : s)) };
    const type: TripEventType = stopAction === 'arrive' ? 'stopArrived' : stopAction === 'depart' ? 'stopDeparted' : 'note';
    const location = stopAction === 'skip' ? ({ source: 'none' } as const) : await this.location.captureForEvent(input.locationNote ?? null);
    return this.commit(trip, next, type, now, input, location, stopId, `stop:${stopAction}`);
  }

  /** Demo-only supervisor override after a safety-critical failure. Not real authorisation. */
  async recordInspectionOverride(tripId: string, inspectionId: string, supervisorName: string, reason: string): Promise<Trip> {
    if (!this.config.allowDemoInspectionOverride) {
      throw new DomainRuleError(['overrideNotAllowed']);
    }
    if (supervisorName.trim().length < 2 || reason.trim().length < 10) {
      throw new DomainRuleError(['overrideDetailsRequired']);
    }
    const trip = await this.requireTrip(tripId);
    if (trip.status !== 'inspectionRequired') {
      throw new DomainRuleError(['invalidStatus']);
    }
    const now = this.clock.nowIso();
    const next: Trip = {
      ...trip,
      updatedAt: now,
      inspectionOverride: { inspectionId, supervisorName: supervisorName.trim(), reason: reason.trim(), recordedAt: now, authorization: 'demoUnverified' },
    };
    return this.commit(trip, next, 'inspectionOverride', now, { note: reason, relatedEntityId: inspectionId }, { source: 'none' }, null, 'inspectionOverride');
  }

  /** Records an informational event without changing status (e.g. a minor incident). */
  async recordEvent(tripId: string, type: TripEventType, input: TripActionInput = {}, location: EventLocation = { source: 'none' }): Promise<void> {
    const trip = await this.requireTrip(tripId);
    const now = this.clock.nowIso();
    const event = this.buildEvent(trip, type, now, input, location, null);
    await this.trips.addEvent(event);
    await this.queue.enqueue({
      entityType: 'tripEvent',
      entityId: event.id,
      operationType: 'create',
      payload: event,
      baseVersion: null,
      operationId: `op-${event.id}`,
    });
  }

  private async commit(
    previous: Trip,
    next: Trip,
    eventType: TripEventType,
    now: string,
    input: TripActionInput,
    location: EventLocation,
    stopId: string | null,
    action: string,
  ): Promise<Trip> {
    const saved = await this.trips.save(next, previous.version);
    const event = this.buildEvent(saved, eventType, now, input, location, stopId);
    await this.trips.addEvent(event);
    const payload: TripTransitionPayload = { action, fromStatus: previous.status, toStatus: saved.status, event, trip: saved };
    await this.queue.enqueue({
      entityType: 'trip',
      entityId: saved.id,
      operationType: 'transition',
      payload,
      baseVersion: previous.version,
      operationId: `op-${event.id}`,
    });
    this.store.upsert(saved);
    return saved;
  }

  private buildEvent(trip: Trip, type: TripEventType, now: string, input: TripActionInput, location: EventLocation, stopId: string | null): TripEvent {
    const session = this.sessions.require();
    return {
      id: newId('evt'),
      organizationId: trip.organizationId,
      tripId: trip.id,
      driverId: session.driverId,
      type,
      occurredAt: now,
      recordedAt: now,
      stopId,
      reasonCode: input.reasonCode ?? null,
      note: input.note?.trim() || null,
      expectedDelayMinutes: input.expectedDelayMinutes ?? null,
      location,
      relatedEntityId: input.relatedEntityId ?? null,
    };
  }

  private async requireTrip(tripId: string): Promise<Trip> {
    const trip = await this.trips.getById(tripId);
    if (!trip) {
      throw new DomainRuleError(['tripNotFound']);
    }
    return trip;
  }
}
