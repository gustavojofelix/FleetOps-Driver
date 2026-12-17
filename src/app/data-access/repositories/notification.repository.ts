import { AppNotification } from '../../core/models/notification';

export abstract class NotificationRepository {
  abstract listMine(): Promise<AppNotification[]>;
  abstract add(notification: AppNotification): Promise<void>;
  abstract markRead(ids: readonly string[], readAt: string): Promise<void>;
}
