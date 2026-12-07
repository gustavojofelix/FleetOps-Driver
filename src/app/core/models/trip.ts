import { Audited, IsoDateTime, TenantOwned } from './common';
import { DocumentType } from './document-record';
import { Money } from './money';
import { TripCargo } from './trip-cargo';
import { TripStatus } from './trip-status';
import { TripStop } from './trip-stop';

export interface TripBudget {
  fuel: Money | null;
  tolls: Money | null;
  allowances: Money | null;
}

export const DECLINE_REASON_CODES = [
  'vehicleUnavailable',
  'driverUnwell',
  'hoursLimit',
  'documentsMissing',
  'other',
] as const;
export type DeclineReasonCode = (typeof DECLINE_REASON_CODES)[number];

export interface DeclineRequest {
  reasonCode: DeclineReasonCode;
  note: string;
  requestedAt: IsoDateTime;
}

/** Demonstration-only override record. Real authorisation must happen on the backend. */
export interface InspectionOverride {
  inspectionId: string;
  supervisorName: string;
  reason: string;
  recordedAt: IsoDateTime;
  authorization: 'demoUnverified';
}

export interface Trip extends TenantOwned, Audited {
  id: string;
  reference: string;
  driverId: string;
  vehicleId: string;
  trailerId: string | null;
  customerName: string;
  status: TripStatus;
  /** Status to return to after a temporary exception (delayed / incidentReported). */
  resumeStatus: TripStatus | null;
  cargo: TripCargo;
  stops: TripStop[];
  plannedDeparture: IsoDateTime;
  plannedArrival: IsoDateTime;
  actualDeparture: IsoDateTime | null;
  actualArrival: IsoDateTime | null;
  completedAt: IsoDateTime | null;
  instructions: string[];
  requiredDocumentTypes: DocumentType[];
  requiresPreTripInspection: boolean;
  crossBorder: boolean;
  plannedDistanceKm: number | null;
  budget: TripBudget;
  startOdometerKm: number | null;
  endOdometerKm: number | null;
  declineRequest: DeclineRequest | null;
  inspectionOverride: InspectionOverride | null;
  cancellationReason: string | null;
}
