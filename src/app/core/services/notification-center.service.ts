import { computed, inject, Injectable, signal } from '@angular/core';
import { NotificationRepository } from '../../data-access/repositories/notification.repository';
import { SessionStore } from '../auth/session-store';
import { EntityRef } from '../models/entity-ref';
import { AppNotification, NotificationPriority, NotificationType } from '../models/notification';
import { SyncOperation } from '../models/sync-operation';
import { Clock } from './clock';

/** In-app notification centre. Read state persists locally. Not a push-notification channel. */
@Injectable({ providedIn: 'root' })
export class NotificationCenter {
  private readonly repository = inject(NotificationRepository);
  private readonly sessions = inject(SessionStore);
  private readonly clock = inject(Clock);

  readonly notifications = signal<AppNotification[]>([]);
  readonly unreadCount = computed(() => this.notifications().filter((n) => !n.readAt).length);
  readonly loaded = signal(false);

  async load(): Promise<void> {
    this.notifications.set(await this.repository.listMine());
    this.loaded.set(true);
  }

  async markRead(id: string): Promise<void> {
    const readAt = this.clock.nowIso();
    await this.repository.markRead(id, readAt);
    this.notifications.update((list) => list.map((n) => (n.id === id && !n.readAt ? { ...n, readAt } : n)));
  }

  async markAllRead(): Promise<void> {
    for (const notification of this.notifications().filter((n) => !n.readAt)) {
      await this.markRead(notification.id);
    }
  }

  /** Adds a locally generated notification. A fixed `id` makes the call idempotent. */
  async add(
    type: NotificationType,
    params: Record<string, string | number>,
    entity: EntityRef | null,
    priority: NotificationPriority = 'normal',
    id = `ntf-local-${crypto.randomUUID()}`,
  ): Promise<void> {
    const session = this.sessions.session();
    if (!session || this.notifications().some((n) => n.id === id)) {
      return;
    }
    const notification: AppNotification = {
      id,
      organizationId: session.organizationId,
      driverId: session.driverId,
      type,
      titleKey: `notifications.types.${type}.title`,
      bodyKey: `notifications.types.${type}.body`,
      params,
      createdAt: this.clock.nowIso(),
      readAt: null,
      priority,
      entity,
    };
    await this.repository.add(notification);
    this.notifications.update((list) => [notification, ...list]);
  }

  async notifySyncProblem(operation: SyncOperation): Promise<void> {
    await this.add(
      'syncFailed',
      { entity: operation.entityType },
      { type: operation.entityType, id: operation.entityId },
      'high',
      `ntf-sync-${operation.id}-${operation.status}`,
    );
  }

  reset(): void {
    this.notifications.set([]);
    this.loaded.set(false);
  }
}
