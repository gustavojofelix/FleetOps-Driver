import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AppNotification, NotificationType } from '../../../core/models/notification';
import { NotificationCenter } from '../../../core/services/notification-center.service';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { Icon } from '../../../shared/components/icon/icon';
import { AppIconName } from '../../../shared/icons';
import { AppDatePipe } from '../../../shared/pipes/format.pipes';
import { TranslateDynamicPipe, TranslatePipe } from '../../../shared/pipes/translate.pipe';

const ICONS: Record<NotificationType, AppIconName> = {
  tripAssigned: 'truck',
  tripScheduleChanged: 'calendar',
  inspectionRequired: 'inspection',
  documentExpiring: 'document',
  expenseRejected: 'receipt',
  expenseApproved: 'receipt',
  deliveryEvidenceRequired: 'camera',
  syncFailed: 'alert',
  incidentFollowUp: 'siren',
};

@Component({
  selector: 'app-notification-list-page',
  imports: [Icon, EmptyState, TranslatePipe, TranslateDynamicPipe, AppDatePipe],
  templateUrl: './notification-list-page.html',
  styleUrl: './notification-list-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationListPage {
  protected readonly center = inject(NotificationCenter);
  private readonly router = inject(Router);
  protected readonly icons = ICONS;

  protected async open(notification: AppNotification): Promise<void> {
    await this.center.markRead(notification.id);
    const target = this.targetFor(notification);
    if (target) {
      await this.router.navigateByUrl(target);
    }
  }

  protected markAll(): void {
    void this.center.markAllRead();
  }

  private targetFor(notification: AppNotification): string | null {
    if (notification.type === 'syncFailed') {
      return '/sync';
    }
    const entity = notification.entity;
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
}
