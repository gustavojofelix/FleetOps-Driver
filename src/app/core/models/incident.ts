import { AttachmentRef } from './attachment-ref';
import { Audited, IsoDateTime, TenantOwned } from './common';
import { EventLocation } from './event-location';

export const INCIDENT_TYPES = [
  'breakdown',
  'accident',
  'delay',
  'cargoDamage',
  'theft',
  'roadObstruction',
  'safetyIssue',
  'other',
] as const;
export type IncidentType = (typeof INCIDENT_TYPES)[number];

export const INCIDENT_SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
export type IncidentSeverity = (typeof INCIDENT_SEVERITIES)[number];

export type IncidentStatus = 'open' | 'acknowledged' | 'resolved';

export interface Incident extends TenantOwned, Audited {
  id: string;
  tripId: string | null;
  vehicleId: string;
  driverId: string;
  type: IncidentType;
  severity: IncidentSeverity;
  description: string;
  immediateAction: string;
  occurredAt: IsoDateTime;
  location: EventLocation;
  photos: AttachmentRef[];
  status: IncidentStatus;
  source: 'driver' | 'inspection';
  inspectionId: string | null;
  /** The vehicle could not continue: the trip waits until the driver resumes it. */
  stopsTrip?: boolean;
  /** What the office answered. */
  officeResponse?: string;
  /** The driver reviewed and accepted a structured draft from the incident assistant. */
  assistantUsed: boolean;
}
