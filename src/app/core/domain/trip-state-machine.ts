import { FeatureFlags, TripPrerequisites } from '../config/app-config';
import { DeliveryConfirmation } from '../models/delivery-confirmation';
import { Trip } from '../models/trip';
import { TripStatus } from '../models/trip-status';

export const TRIP_ACTIONS = [
  'accept',
  'requestDecline',
  'failInspection',
  'markReady',
  'depart',
  'reportDelay',
  'reportIncident',
  'resume',
  'arrive',
  'confirmDelivery',
  'recordFailedDelivery',
  'complete',
] as const;
export type TripAction = (typeof TRIP_ACTIONS)[number];

export type TransitionBlockReason =
  | 'invalidStatus'
  | 'inspectionRequired'
  | 'safetyFailure'
  | 'otherTripActive'
  | 'stopsPending'
  | 'deliveryRequired'
  | 'deliveryNotFailed'
  | 'signatureRequired'
  | 'endOdometerRequired'
  | 'endOdometerInvalid';

/** Facts gathered by the workflow service before evaluating a transition. */
export interface TransitionContext {
  /** Latest submitted pre-trip inspection for this trip has no safety-critical failure. */
  passedInspection: boolean;
  /** Latest submitted pre-trip inspection has a safety-critical failure. */
  unresolvedSafetyFailure: boolean;
  /** Another trip of the same driver is currently on the road. */
  otherTripOnRoad: boolean;
  /** Most recent delivery confirmation for the trip. */
  latestDelivery: DeliveryConfirmation | null;
  /** Only for `complete`. */
  endOdometerKm: number | null;
  prerequisites: TripPrerequisites;
  /** What cannot be recorded cannot be required either. */
  features: Pick<FeatureFlags, 'stopProgress' | 'proofOfDelivery'>;
}

export interface TransitionCheck {
  action: TripAction;
  allowed: boolean;
  reasons: TransitionBlockReason[];
  nextStatus: TripStatus | null;
}

type Target = TripStatus | 'unchanged' | 'resume';

interface TransitionRule {
  from: readonly TripStatus[];
  to: Target;
}

/**
 * The only permitted status changes. Anything not listed here is rejected.
 * `unchanged` = the action records an event but keeps the status (awaiting dispatch).
 * `resume`    = return to the status saved when the temporary exception began.
 */
export const TRIP_TRANSITIONS: Readonly<Record<TripAction, TransitionRule>> = {
  accept: { from: ['assigned'], to: 'accepted' },
  requestDecline: { from: ['assigned'], to: 'unchanged' },
  failInspection: { from: ['accepted', 'inspectionRequired', 'readyToDepart'], to: 'inspectionRequired' },
  markReady: { from: ['accepted', 'inspectionRequired'], to: 'readyToDepart' },
  depart: { from: ['readyToDepart'], to: 'inTransit' },
  reportDelay: { from: ['inTransit'], to: 'delayed' },
  reportIncident: { from: ['readyToDepart', 'inTransit', 'delayed', 'arrived'], to: 'incidentReported' },
  resume: { from: ['delayed', 'incidentReported'], to: 'resume' },
  arrive: { from: ['inTransit', 'delayed'], to: 'arrived' },
  confirmDelivery: { from: ['arrived'], to: 'delivered' },
  recordFailedDelivery: { from: ['arrived'], to: 'unchanged' },
  complete: { from: ['delivered'], to: 'completed' },
};

/** Actions offered to the driver in a given status (in display order). */
export function actionsForStatus(status: TripStatus): TripAction[] {
  return TRIP_ACTIONS.filter((action) => action !== 'failInspection' && TRIP_TRANSITIONS[action].from.includes(status));
}

export function evaluateTransition(trip: Trip, action: TripAction, context: TransitionContext): TransitionCheck {
  const rule = TRIP_TRANSITIONS[action];
  if (!rule.from.includes(trip.status)) {
    return { action, allowed: false, reasons: ['invalidStatus'], nextStatus: null };
  }

  const reasons: TransitionBlockReason[] = [];
  const hasOverride = trip.inspectionOverride !== null;

  switch (action) {
    case 'markReady':
      if (context.unresolvedSafetyFailure && !hasOverride) {
        reasons.push('safetyFailure');
      } else if (trip.requiresPreTripInspection && !context.passedInspection && !hasOverride) {
        reasons.push('inspectionRequired');
      }
      break;
    case 'depart':
      if (context.otherTripOnRoad) {
        reasons.push('otherTripActive');
      }
      break;
    case 'arrive': {
      const intermediate = trip.stops.slice(0, -1);
      if (context.features.stopProgress && intermediate.some((stop) => stop.status === 'pending' || stop.status === 'arrived')) {
        reasons.push('stopsPending');
      }
      break;
    }
    case 'confirmDelivery': {
      if (!context.features.proofOfDelivery) {
        break;
      }
      const delivery = context.latestDelivery;
      if (!delivery || delivery.outcome === 'failed') {
        reasons.push('deliveryRequired');
      } else if (context.prerequisites.requireDeliverySignature && !delivery.signature) {
        reasons.push('signatureRequired');
      }
      break;
    }
    case 'recordFailedDelivery':
      if (context.latestDelivery?.outcome !== 'failed') {
        reasons.push('deliveryNotFailed');
      }
      break;
    case 'complete': {
      const delivery = context.latestDelivery;
      if (context.features.proofOfDelivery && (!delivery || delivery.outcome === 'failed')) {
        reasons.push('deliveryRequired');
      }
      if (context.prerequisites.requireEndOdometer) {
        if (context.endOdometerKm === null) {
          reasons.push('endOdometerRequired');
        } else if (trip.startOdometerKm !== null && context.endOdometerKm < trip.startOdometerKm) {
          reasons.push('endOdometerInvalid');
        }
      }
      break;
    }
    default:
      break;
  }

  return { action, allowed: reasons.length === 0, reasons, nextStatus: resolveTarget(trip, rule.to) };
}

function resolveTarget(trip: Trip, target: Target): TripStatus {
  if (target === 'unchanged') {
    return trip.status;
  }
  if (target === 'resume') {
    return trip.resumeStatus ?? 'inTransit';
  }
  return target;
}

/** Whether the action starts a temporary exception that should remember where to resume. */
export function entersException(action: TripAction): boolean {
  return action === 'reportDelay' || action === 'reportIncident';
}
