import { ALL_FEATURES, DEFAULT_APP_CONFIG } from '../config/app-config';
import { DeliveryConfirmation } from '../models/delivery-confirmation';
import { Trip } from '../models/trip';
import { TripStatus } from '../models/trip-status';
import { actionsForStatus, evaluateTransition, TransitionContext, TRIP_TRANSITIONS } from './trip-state-machine';

function trip(status: TripStatus, overrides: Partial<Trip> = {}): Trip {
  return {
    id: 'trp-x',
    organizationId: 'org-a',
    reference: 'T-1',
    driverId: 'drv-a',
    vehicleId: 'veh-a',
    trailerId: null,
    customerName: 'Customer',
    status,
    resumeStatus: null,
    cargo: { description: '', weightKg: null, hazardous: false, containerNumbers: [], sealNumbers: [], lines: [] },
    stops: [
      { id: 's1', sequence: 1, type: 'pickup', name: 'A', city: 'Beira', countryCode: 'MZ', plannedArrival: null, actualArrival: null, actualDeparture: null, status: 'departed' },
      { id: 's2', sequence: 2, type: 'rest', name: 'B', city: 'Inchope', countryCode: 'MZ', plannedArrival: null, actualArrival: null, actualDeparture: null, status: 'departed' },
      { id: 's3', sequence: 3, type: 'delivery', name: 'C', city: 'Tete', countryCode: 'MZ', plannedArrival: null, actualArrival: null, actualDeparture: null, status: 'pending' },
    ],
    plannedDeparture: '2026-10-25T06:00:00+02:00',
    plannedArrival: '2026-10-25T18:00:00+02:00',
    actualDeparture: null,
    actualArrival: null,
    completedAt: null,
    instructions: [],
    requiredDocumentTypes: [],
    requiresPreTripInspection: true,
    crossBorder: false,
    plannedDistanceKm: null,
    budget: { fuel: null, tolls: null, allowances: null },
    startOdometerKm: 1000,
    endOdometerKm: null,
    declineRequest: null,
    inspectionOverride: null,
    cancellationReason: null,
    createdAt: '',
    updatedAt: '',
    version: 1,
    ...overrides,
  };
}

const delivery = (outcome: DeliveryConfirmation['outcome'], signed = true) =>
  ({ outcome, signature: signed ? { id: 'sig' } : null }) as DeliveryConfirmation;

function ctx(overrides: Partial<TransitionContext> = {}): TransitionContext {
  return {
    passedInspection: false,
    unresolvedSafetyFailure: false,
    otherTripOnRoad: false,
    latestDelivery: null,
    endOdometerKm: null,
    prerequisites: DEFAULT_APP_CONFIG.trip,
    features: ALL_FEATURES,
    ...overrides,
  };
}

describe('trip state machine', () => {
  it('rejects transitions that are not in the table', () => {
    const result = evaluateTransition(trip('assigned'), 'depart', ctx());
    expect(result.allowed).toBe(false);
    expect(result.reasons).toEqual(['invalidStatus']);
  });

  it('never allows a completed or cancelled trip to change', () => {
    for (const status of ['completed', 'cancelled'] as const) {
      expect(actionsForStatus(status)).toEqual([]);
    }
  });

  it('accepts an assigned trip', () => {
    expect(evaluateTransition(trip('assigned'), 'accept', ctx()).nextStatus).toBe('accepted');
  });

  it('records an inability-to-accept request without changing status', () => {
    const result = evaluateTransition(trip('assigned'), 'requestDecline', ctx());
    expect(result).toMatchObject({ allowed: true, nextStatus: 'assigned' });
  });

  it('requires a passed inspection before the vehicle can be marked ready', () => {
    expect(evaluateTransition(trip('accepted'), 'markReady', ctx()).reasons).toEqual(['inspectionRequired']);
    expect(evaluateTransition(trip('accepted'), 'markReady', ctx({ passedInspection: true })).allowed).toBe(true);
  });

  it('allows ready without inspection when the trip does not require one', () => {
    expect(evaluateTransition(trip('accepted', { requiresPreTripInspection: false }), 'markReady', ctx()).allowed).toBe(true);
  });

  it('blocks departure readiness after a safety-critical failure unless an override is recorded', () => {
    const failed = ctx({ unresolvedSafetyFailure: true });
    expect(evaluateTransition(trip('inspectionRequired'), 'markReady', failed).reasons).toEqual(['safetyFailure']);
    const overridden = trip('inspectionRequired', {
      inspectionOverride: { inspectionId: 'i', supervisorName: 'S', reason: 'r', recordedAt: '', authorization: 'demoUnverified' },
    });
    expect(evaluateTransition(overridden, 'markReady', failed).allowed).toBe(true);
  });

  it('prevents starting a second trip while another is on the road', () => {
    expect(evaluateTransition(trip('readyToDepart'), 'depart', ctx({ otherTripOnRoad: true })).reasons).toEqual(['otherTripActive']);
    expect(evaluateTransition(trip('readyToDepart'), 'depart', ctx()).nextStatus).toBe('inTransit');
  });

  it('returns to the saved status when resuming after a delay', () => {
    const delayed = trip('delayed', { resumeStatus: 'inTransit' });
    expect(evaluateTransition(delayed, 'resume', ctx()).nextStatus).toBe('inTransit');
    const incidentBeforeDeparture = trip('incidentReported', { resumeStatus: 'readyToDepart' });
    expect(evaluateTransition(incidentBeforeDeparture, 'resume', ctx()).nextStatus).toBe('readyToDepart');
  });

  it('requires intermediate stops to be completed or skipped before arrival', () => {
    const pendingStop = trip('inTransit');
    pendingStop.stops[1] = { ...pendingStop.stops[1], status: 'pending' };
    expect(evaluateTransition(pendingStop, 'arrive', ctx()).reasons).toEqual(['stopsPending']);
    expect(evaluateTransition(trip('inTransit'), 'arrive', ctx()).allowed).toBe(true);
  });

  it('confirms delivery only with a non-failed, signed proof of delivery', () => {
    expect(evaluateTransition(trip('arrived'), 'confirmDelivery', ctx()).reasons).toEqual(['deliveryRequired']);
    expect(evaluateTransition(trip('arrived'), 'confirmDelivery', ctx({ latestDelivery: delivery('failed') })).reasons).toEqual(['deliveryRequired']);
    expect(evaluateTransition(trip('arrived'), 'confirmDelivery', ctx({ latestDelivery: delivery('partial', false) })).reasons).toEqual(['signatureRequired']);
    expect(evaluateTransition(trip('arrived'), 'confirmDelivery', ctx({ latestDelivery: delivery('partial') })).nextStatus).toBe('delivered');
  });

  it('keeps a failed delivery at arrived, awaiting dispatch', () => {
    const result = evaluateTransition(trip('arrived'), 'recordFailedDelivery', ctx({ latestDelivery: delivery('failed', false) }));
    expect(result).toMatchObject({ allowed: true, nextStatus: 'arrived' });
  });

  it('cannot complete by changing status: delivery and a valid end odometer are prerequisites', () => {
    const delivered = trip('delivered');
    expect(evaluateTransition(delivered, 'complete', ctx({ latestDelivery: delivery('full') })).reasons).toEqual(['endOdometerRequired']);
    expect(evaluateTransition(delivered, 'complete', ctx({ latestDelivery: delivery('full'), endOdometerKm: 900 })).reasons).toEqual(['endOdometerInvalid']);
    expect(evaluateTransition(delivered, 'complete', ctx({ latestDelivery: delivery('full'), endOdometerKm: 1590 })).nextStatus).toBe('completed');
    // Dispatch may have marked it as delivered: the driver is not stuck without a proof.
    expect(evaluateTransition(delivered, 'complete', ctx({ endOdometerKm: 1590 })).allowed).toBe(true);
    expect(evaluateTransition(trip('inTransit'), 'complete', ctx({ latestDelivery: delivery('full'), endOdometerKm: 1590 })).allowed).toBe(false);
  });

  it('defines a target for every action', () => {
    for (const rule of Object.values(TRIP_TRANSITIONS)) {
      expect(rule.from.length).toBeGreaterThan(0);
    }
  });
});
