import { Audited, IsoDateTime, TenantOwned } from './common';
import { InspectionItem } from './inspection-item';

export type InspectionType = 'preTrip' | 'postTrip';
export type InspectionStatus = 'draft' | 'submitted' | 'underReview' | 'accepted' | 'actionRequired';

export interface Inspection extends TenantOwned, Audited {
  id: string;
  tripId: string | null;
  vehicleId: string;
  trailerId: string | null;
  driverId: string;
  type: InspectionType;
  startedAt: IsoDateTime;
  submittedAt: IsoDateTime | null;
  odometerKm: number | null;
  items: InspectionItem[];
  generalNotes: string;
  status: InspectionStatus;
  hasSafetyCriticalFailure: boolean;
  /** Incident raised automatically for a safety-critical failure. */
  incidentId: string | null;
}
