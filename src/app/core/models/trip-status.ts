export const TRIP_STATUSES = [
  'assigned',
  'accepted',
  'inspectionRequired',
  'readyToDepart',
  'inTransit',
  'arrived',
  'delivered',
  'completed',
  'delayed',
  'cancelled',
  'incidentReported',
] as const;

export type TripStatus = (typeof TRIP_STATUSES)[number];

/** Statuses in which the trip is the driver's current operational task. */
export const ACTIVE_TRIP_STATUSES: readonly TripStatus[] = [
  'inspectionRequired',
  'readyToDepart',
  'inTransit',
  'delayed',
  'incidentReported',
  'arrived',
  'delivered',
];

/** Trips on the road: only one may be in this set at a time per driver. */
export const ON_ROAD_TRIP_STATUSES: readonly TripStatus[] = ['inTransit', 'delayed', 'incidentReported', 'arrived', 'delivered'];

export const UPCOMING_TRIP_STATUSES: readonly TripStatus[] = ['assigned', 'accepted'];

export const CLOSED_TRIP_STATUSES: readonly TripStatus[] = ['completed', 'cancelled'];
