import { IsoDateTime, TenantOwned } from './common';
import { EntityRef } from './entity-ref';

export type NotificationType =
  | 'tripAssigned'
  | 'tripScheduleChanged'
  | 'tripUpdated'
  | 'tripCancelled'
  | 'tripRemoved'
  | 'inspectionRequired'
  | 'documentExpiring'
  | 'documentExpired'
  | 'expenseRejected'
  | 'expenseApproved'
  | 'deliveryEvidenceRequired'
  | 'syncFailed'
  | 'incidentFollowUp';

export type NotificationPriority = 'low' | 'normal' | 'high';

/**
 * In-app notification. Named `AppNotification` to avoid clashing with the DOM `Notification` global.
 * Title/body are translation keys; `params` hold safe, non-sensitive interpolation values.
 */
export interface AppNotification extends TenantOwned {
  id: string;
  driverId: string;
  type: NotificationType;
  titleKey: string;
  bodyKey: string;
  params: Record<string, string | number>;
  createdAt: IsoDateTime;
  readAt: IsoDateTime | null;
  priority: NotificationPriority;
  entity: EntityRef | null;
}
