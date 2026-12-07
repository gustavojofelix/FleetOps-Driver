import { AttachmentRef } from './attachment-ref';
import { Audited, IsoDateTime, TenantOwned } from './common';
import { DeliveryLine } from './delivery-line';
import { EventLocation } from './event-location';

export type DeliveryOutcome = 'full' | 'partial' | 'failed';

export const DELIVERY_FAILURE_REASONS = [
  'receiverAbsent',
  'refusedByReceiver',
  'wrongAddress',
  'siteClosed',
  'documentationIssue',
  'other',
] as const;
export type DeliveryFailureReason = (typeof DELIVERY_FAILURE_REASONS)[number];

export interface DeliveryConfirmation extends TenantOwned, Audited {
  id: string;
  tripId: string;
  stopId: string;
  driverId: string;
  outcome: DeliveryOutcome;
  receiverName: string;
  receiverRole: string;
  deliveredAt: IsoDateTime;
  notes: string;
  lines: DeliveryLine[];
  failureReason: DeliveryFailureReason | null;
  signature: AttachmentRef | null;
  photos: AttachmentRef[];
  location: EventLocation;
}
