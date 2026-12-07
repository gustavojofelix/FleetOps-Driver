import { IsoDateTime, TenantOwned } from './common';
import { EventLocation } from './event-location';

export type TripEventType =
  | 'assigned'
  | 'accepted'
  | 'declineRequested'
  | 'inspectionSubmitted'
  | 'inspectionFailed'
  | 'inspectionOverride'
  | 'readyToDepart'
  | 'departed'
  | 'stopArrived'
  | 'stopDeparted'
  | 'delayReported'
  | 'resumed'
  | 'incidentReported'
  | 'arrived'
  | 'delivered'
  | 'deliveryFailed'
  | 'completed'
  | 'cancelled'
  | 'note';

export const DELAY_REASON_CODES = [
  'borderQueue',
  'traffic',
  'roadCondition',
  'loadingWait',
  'vehicleIssue',
  'weather',
  'restBreak',
  'other',
] as const;
export type DelayReasonCode = (typeof DELAY_REASON_CODES)[number];

export interface TripEvent extends TenantOwned {
  id: string;
  tripId: string;
  driverId: string;
  type: TripEventType;
  occurredAt: IsoDateTime;
  recordedAt: IsoDateTime;
  stopId: string | null;
  reasonCode: string | null;
  note: string | null;
  /** Expected delay in minutes as estimated by the driver; never computed by the app. */
  expectedDelayMinutes: number | null;
  location: EventLocation;
  relatedEntityId: string | null;
}
