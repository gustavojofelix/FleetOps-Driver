import { effect, inject, Injectable, Injector, signal, untracked } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter, firstValueFrom, take } from 'rxjs';
import { FixtureSeeder } from '../../data-access/mock/fixture-seeder';
import { PinChangeOutcome } from '../../data-access/repositories/auth.repository';
import { SessionService, SignInResult } from '../auth/session.service';
import { SessionStore } from '../auth/session-store';
import { DocumentService } from '../domain/document.service';
import { ExpenseService } from '../domain/expense.service';
import { IncidentService } from '../domain/incident.service';
import { TripLocationService } from '../gps/trip-location.service';
import { AttachmentStore, DeviceAttachmentStore } from '../storage/attachment-store';
import { SyncEngine } from '../sync/sync-engine.service';
import { SyncQueueService } from '../sync/sync-queue.service';
import { TranslationKey } from '../i18n/translation-key';
import { ConnectivityService } from './connectivity.service';
import { DriverContextService } from './driver-context.service';
import { NotificationCenter, notificationTarget } from './notification-center.service';
import { PushData } from './push-platform';
import { PushService } from './push.service';
import { ReminderService } from './reminder.service';
import { ToastService } from './toast.service';
import { TripStore } from './trip-store.service';

/** Dispatch changes trips while the app is open; this often is enough without draining a data plan. */
const REFRESH_EVERY_MS = 60_000;

/** Coordinates what happens around sign-in, sign-out and demo reset. */
@Injectable({ providedIn: 'root' })
export class AppSessionService {
  private readonly session = inject(SessionService);
  private readonly sessions = inject(SessionStore);
  private readonly context = inject(DriverContextService);
  private readonly trips = inject(TripStore);
  private readonly queue = inject(SyncQueueService);
  private readonly sync = inject(SyncEngine);
  private readonly notifications = inject(NotificationCenter);
  private readonly expenses = inject(ExpenseService);
  private readonly documents = inject(DocumentService);
  private readonly incidents = inject(IncidentService);
  private readonly location = inject(TripLocationService);
  private readonly reminders = inject(ReminderService);
  private readonly push = inject(PushService);
  private readonly toast = inject(ToastService);
  private readonly seeder = inject(FixtureSeeder);
  private readonly attachments = inject(AttachmentStore);
  private readonly connectivity = inject(ConnectivityService);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private refreshedAt = 0;
  private refreshing = false;

  readonly loadError = signal(false);

  async signIn(identifier: string, secret: string): Promise<SignInResult> {
    const result = await this.session.signIn(identifier, secret);
    if (result.ok) {
      await this.loadSessionData();
    }
    return result;
  }

  /** Restores a saved session at start-up; drops it if the driver no longer exists locally. */
  async restore(): Promise<boolean> {
    if (!(await this.session.restore())) {
      return false;
    }
    await this.loadSessionData();
    if (!this.context.driver()) {
      await this.signOut();
      return false;
    }
    return true;
  }

  changePin(pin: string): Promise<PinChangeOutcome> {
    return this.session.changePin(pin);
  }

  /**
   * With the backend: reads the driver's data again when the app comes back to the foreground,
   * when the connection returns, and once a minute while the app is open.
   */
  keepFresh(): void {
    document.addEventListener('visibilitychange', () => void this.refresh());
    setInterval(() => void this.refresh(), REFRESH_EVERY_MS);
    effect(
      () => {
        if (this.connectivity.online()) {
          untracked(() => void this.refresh());
        }
      },
      { injector: this.injector },
    );
  }

  /** Reads the driver's data again; a driver whose access was taken away is signed out. */
  async refresh(now = false): Promise<void> {
    const due = now || (Date.now() - this.refreshedAt >= REFRESH_EVERY_MS / 2 && document.visibilityState === 'visible');
    if (this.refreshing || !due || !this.sessions.isAuthenticated() || !this.connectivity.online()) {
      return;
    }
    this.refreshing = true;
    try {
      await this.context.load();
      if (!this.context.driver()) {
        await this.signOut();
        await this.router.navigateByUrl('/login');
        return;
      }
      await Promise.all([this.trips.load(), this.expenses.load(), this.incidents.load(), this.documents.load(), this.notifications.load()]);
      this.refreshedAt = Date.now();
      void this.push.announce();
    } catch {
      // What is on the screen stays; the next refresh tries again.
    } finally {
      this.refreshing = false;
    }
  }

  async signOut(): Promise<void> {
    await this.location.stopTracking();
    // While there is still a login to say so with.
    await this.push.stop().catch(() => undefined);
    await this.session.signOut();
    this.clearMemory();
  }

  /**
   * Demo reset: discards every local change (including unsynchronised work and evidence files)
   * and reloads fixtures. Preferences (language, theme) are kept. Affects only this app's storage.
   */
  async resetDemoData(): Promise<void> {
    await this.location.stopTracking();
    if (this.attachments instanceof DeviceAttachmentStore) {
      await this.attachments.clearNativeFiles();
    }
    await this.seeder.reseed();
    this.clearMemory();
    if (this.sessions.isAuthenticated()) {
      await this.loadSessionData();
      if (!this.context.driver()) {
        await this.signOut();
      }
    }
  }

  async loadSessionData(): Promise<void> {
    try {
      await this.context.load();
      // First: the expenses look up what the server refused.
      await this.queue.load();
      await Promise.all([
        this.trips.load(),
        this.notifications.load(),
        this.expenses.load(),
        this.documents.load(),
        this.incidents.load(),
      ]);
      this.loadError.set(false);
      this.refreshedAt = Date.now();
      void this.location.resume().catch(() => undefined);
      void this.reminders.scheduleDocumentReminders(this.documents.documents()).catch(() => undefined);
      void this.sync.syncNow();
      void this.push
        .start({ received: (data) => void this.pushReceived(data), opened: (data) => void this.pushOpened(data) })
        .catch(() => undefined);
    } catch {
      this.loadError.set(true);
    }
  }

  /** The app is open: what the message is about appears by itself, and a short note says so. */
  private async pushReceived({ notificationId }: PushData): Promise<void> {
    await this.refresh(true);
    const notification = this.notifications.notifications().find((n) => n.id === notificationId);
    if (notification) {
      this.toast.show(notification.titleKey as TranslationKey, 'info');
    }
  }

  private async pushOpened({ notificationId }: PushData): Promise<void> {
    if (!this.sessions.isAuthenticated()) {
      return;
    }
    const find = () => this.notifications.notifications().find((n) => n.id === notificationId);
    if (!find()) {
      await this.refresh(true);
    }
    if (!this.router.navigated) {
      // The tap started the app: its first screen comes first, so that "back" leads there.
      await firstValueFrom(this.router.events.pipe(filter((event) => event instanceof NavigationEnd), take(1)));
    }
    const notification = find();
    if (notification) {
      await this.notifications.markRead(notification.id);
    }
    await this.router.navigateByUrl((notification && notificationTarget(notification)) ?? '/notifications');
  }

  private clearMemory(): void {
    this.context.reset();
    this.trips.reset();
    this.queue.reset();
    this.notifications.reset();
    this.expenses.expenses.set([]);
    this.documents.documents.set([]);
    this.incidents.incidents.set([]);
  }
}
