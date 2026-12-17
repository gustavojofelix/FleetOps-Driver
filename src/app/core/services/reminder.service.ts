import { inject, Injectable, signal } from '@angular/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { DocumentRecord } from '../models/document-record';
import { TranslationService } from '../i18n/translation.service';
import { KeyValueStore } from '../storage/key-value-store';
import { Clock } from './clock';

const REMINDERS_KEY = 'deviceReminders';
const REMINDER_LEAD_DAYS = 7;
const REMINDER_HOUR_UTC = 6; // 08:00 in Africa/Maputo (UTC+2, no DST)

export type ReminderPermissionOutcome = 'enabled' | 'disabled' | 'denied' | 'unsupported';

/**
 * Optional on-device reminders for expiring documents, scheduled with Local Notifications.
 * They need no connection; messages from the office are another matter (`PushService`).
 */
@Injectable({ providedIn: 'root' })
export class ReminderService {
  private readonly store = inject(KeyValueStore);
  private readonly clock = inject(Clock);
  private readonly i18n = inject(TranslationService);

  readonly enabled = signal(false);

  async init(): Promise<void> {
    this.enabled.set((await this.store.get<boolean>(REMINDERS_KEY)) ?? false);
  }

  async setEnabled(enabled: boolean, documents: readonly DocumentRecord[]): Promise<ReminderPermissionOutcome> {
    try {
      if (!enabled) {
        await this.cancelAll();
        this.enabled.set(false);
        await this.store.set(REMINDERS_KEY, false);
        return 'disabled';
      }
      const permission = await LocalNotifications.requestPermissions();
      if (permission.display !== 'granted') {
        return 'denied';
      }
      this.enabled.set(true);
      await this.store.set(REMINDERS_KEY, true);
      await this.scheduleDocumentReminders(documents);
      return 'enabled';
    } catch {
      return 'unsupported';
    }
  }

  async scheduleDocumentReminders(documents: readonly DocumentRecord[]): Promise<void> {
    if (!this.enabled()) {
      return;
    }
    await this.cancelAll();
    const now = this.clock.now().getTime();
    const notifications = documents
      .filter((document) => document.expiresOn)
      .map((document, index) => {
        const expiry = Date.parse(`${document.expiresOn}T${String(REMINDER_HOUR_UTC).padStart(2, '0')}:00:00Z`);
        const remindAt = Math.max(expiry - REMINDER_LEAD_DAYS * 86_400_000, now + 60_000);
        return { document, index, remindAt, expiry };
      })
      .filter(({ expiry }) => expiry > now)
      .map(({ document, index, remindAt }) => ({
        id: 7000 + index,
        title: this.i18n.t('reminders.documentTitle'),
        body: this.i18n.t('reminders.documentBody', {
          document: document.title || this.i18n.translate(`documents.types.${document.type}`),
          reference: document.reference,
        }),
        schedule: { at: new Date(remindAt), allowWhileIdle: true },
      }));
    if (notifications.length) {
      await LocalNotifications.schedule({ notifications });
    }
  }

  private async cancelAll(): Promise<void> {
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length) {
      await LocalNotifications.cancel({ notifications: pending.notifications.map(({ id }) => ({ id })) });
    }
  }
}
