import { computed, inject, Injectable, signal } from '@angular/core';
import { NotificationRepository } from '../../data-access/repositories/notification.repository';
import { SessionStore } from '../auth/session-store';
import { EntityRef } from '../models/entity-ref';
import { AppNotification, NotificationPriority, NotificationType } from '../models/notification';
import { SyncOperation } from '../models/sync-operation';
import { Clock } from './clock';

/**
 * What the driver should know: what the office did (from the backend) and what could not be sent
 * (from this phone). Push messages only announce it: see `PushService`.
 */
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
    await this.read([id]);
  }

  async markAllRead(): Promise<void> {
    await this.read(this.notifications().map((n) => n.id));
  }

  private async read(ids: readonly string[]): Promise<void> {
    const unread = this.notifications().filter((n) => !n.readAt && ids.includes(n.id)).map((n) => n.id);
    if (!unread.length) {
      return;
    }
    const readAt = this.clock.nowIso();
    await this.repository.markRead(unread, readAt);
    this.notifications.update((list) => list.map((n) => (unread.includes(n.id) ? { ...n, readAt } : n)));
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

/** The screen a notification is about; `null` when there is nothing more to see. */
export function notificationTarget({ type, entity }: Pick<AppNotification, 'type' | 'entity'>): string | null {
  if (type === 'syncFailed') {
    return '/sync';
  }
  if (type === 'tripRemoved') {
    // It is no longer on this phone.
    return '/trips';
  }
  switch (entity?.type) {
    case 'trip':
      return `/trips/${entity.id}`;
    case 'expense':
      return `/expenses/${entity.id}`;
    case 'incident':
      return `/incidents/${entity.id}`;
    case 'document':
      return '/documents';
    default:
      return null;
  }
}
