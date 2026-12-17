import { Trip } from './trip';
import { TripEvent } from './trip-event';
import { TripStatus } from './trip-status';

/** Payload of a trip `transition` operation: what the driver did and the trip as it became. */
export interface TripTransitionPayload {
  /** A `TripAction`, `stop:<action>` or `inspectionOverride`. */
  action: string;
  fromStatus: TripStatus;
  toStatus: TripStatus;
  event: TripEvent;
  trip: Trip;
}
