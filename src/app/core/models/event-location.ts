import { GpsPosition } from './gps-position';

/** Location evidence attached to an event: a real device fix, a manual description, or nothing. */
export type EventLocation =
  | { source: 'device'; position: GpsPosition; description: string | null }
  | { source: 'manual'; description: string }
  | { source: 'none' };
