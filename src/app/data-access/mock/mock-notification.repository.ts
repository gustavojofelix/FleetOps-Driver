import { inject, Injectable } from '@angular/core';
import { SessionStore } from '../../core/auth/session-store';
import { AppNotification } from '../../core/models/notification';
import { LocalDatabase } from '../../core/storage/local-database';
import { NotificationRepository } from '../repositories/notification.repository';
import { ScopedCollection } from './scoped-collection';

@Injectable()
export class MockNotificationRepository extends NotificationRepository {
  private readonly notifications = new ScopedCollection(
    inject(LocalDatabase),
    inject(SessionStore),
    'notifications',
    (notification, session) => notification.driverId === session.driverId,
  );

  async listMine(): Promise<AppNotification[]> {
    return (await this.notifications.list()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async add(notification: AppNotification): Promise<void> {
    await this.notifications.insert(notification);
  }

  async markRead(ids: readonly string[], readAt: string): Promise<void> {
    for (const id of ids) {
      const notification = await this.notifications.get(id);
      if (notification && !notification.readAt) {
        await this.notifications.insert({ ...notification, readAt });
      }
    }
  }
}
