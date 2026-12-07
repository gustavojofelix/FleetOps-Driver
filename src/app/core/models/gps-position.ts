import { IsoDateTime } from './common';

/**
 * A position fix reported by the device's location provider.
 * The app never fabricates these: `source` is always the real provider.
 */
export interface GpsPosition {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  altitudeMeters: number | null;
  speedMps: number | null;
  headingDegrees: number | null;
  /** Time the fix was produced by the provider. */
  fixedAt: IsoDateTime;
  source: 'device';
}

/** A stored position record associated with an active trip. */
export interface TripPositionRecord {
  id: string;
  organizationId: string;
  tripId: string;
  driverId: string;
  position: GpsPosition;
  recordedAt: IsoDateTime;
  reason: 'tripEvent' | 'foregroundTracking' | 'manualCheck';
}
