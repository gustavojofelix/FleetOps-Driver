import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { App } from '@capacitor/app';
import { PluginListenerHandle } from '@capacitor/core';
import { TripRepository } from '../../data-access/repositories/trip.repository';
import { newId } from '../../shared/utils/id';
import { SessionStore } from '../auth/session-store';
import { APP_CONFIG } from '../config/app-config';
import { EventLocation } from '../models/event-location';
import { GpsPosition, TripPositionRecord } from '../models/gps-position';
import { Clock } from '../services/clock';
import { SyncQueueService } from '../sync/sync-queue.service';
import { LocationService } from './location-service';

/**
 * Trip-scoped use of location:
 * - captures evidence for an event only when the driver has granted permission;
 * - runs optional foreground tracking for ONE active trip, started and stopped explicitly,
 *   paused while the app is in the background and throttled to save battery.
 */
@Injectable({ providedIn: 'root' })
export class TripLocationService {
  private readonly location = inject(LocationService);
  private readonly trips = inject(TripRepository);
  private readonly queue = inject(SyncQueueService);
  private readonly sessions = inject(SessionStore);
  private readonly clock = inject(Clock);
  private readonly config = inject(APP_CONFIG).gps;

  private lastRecordedAt = 0;
  private appStateListener: PluginListenerHandle | null = null;

  /** The trip whose position is being shared, or null. Visible in the app header. */
  readonly trackedTripId = signal<string | null>(null);
  readonly isTracking = computed(() => this.trackedTripId() !== null);
  readonly pausedInBackground = signal(false);
  readonly recordedCount = signal(0);

  constructor() {
    inject(DestroyRef).onDestroy(() => void this.stopTracking());
  }

  /**
   * Location evidence for an event. Uses GPS only if permission is already granted
   * (no surprise prompts mid-workflow). Falls back to the driver's manual description.
   */
  async captureForEvent(manualDescription: string | null): Promise<EventLocation> {
    const description = manualDescription?.trim() || null;
    if ((await this.location.checkPermission()) === 'granted') {
      const result = await this.location.getCurrentPosition();
      if (result.ok) {
        return { source: 'device', position: result.position, description };
      }
    }
    return description ? { source: 'manual', description } : { source: 'none' };
  }

  async startTracking(tripId: string): Promise<boolean> {
    if (this.trackedTripId() === tripId) {
      return true;
    }
    await this.stopTracking();
    const permission = await this.location.requestPermission();
    if (permission !== 'granted') {
      return false;
    }
    const started = await this.location.startWatching((position) => void this.onFix(tripId, position));
    if (!started) {
      return false;
    }
    this.trackedTripId.set(tripId);
    this.lastRecordedAt = 0;
    await this.listenToLifecycle();
    return true;
  }

  async stopTracking(): Promise<void> {
    this.trackedTripId.set(null);
    this.pausedInBackground.set(false);
    await this.location.stopWatching();
    await this.appStateListener?.remove();
    this.appStateListener = null;
  }

  private async onFix(tripId: string, position: GpsPosition): Promise<void> {
    const session = this.sessions.session();
    const now = this.clock.now().getTime();
    if (!session || this.trackedTripId() !== tripId || now - this.lastRecordedAt < this.config.trackingRecordIntervalMs) {
      return;
    }
    this.lastRecordedAt = now;
    const record: TripPositionRecord = {
      id: newId('pos'),
      organizationId: session.organizationId,
      tripId,
      driverId: session.driverId,
      position,
      recordedAt: this.clock.nowIso(),
      reason: 'foregroundTracking',
    };
    await this.trips.addPosition(record);
    await this.queue.enqueue({ entityType: 'position', entityId: record.id, operationType: 'create', payload: record, baseVersion: null, operationId: `op-${record.id}` });
    this.recordedCount.update((count) => count + 1);
  }

  /** Foreground-only: stop the watch when backgrounded and resume when active again. */
  private async listenToLifecycle(): Promise<void> {
    if (this.appStateListener) {
      return;
    }
    try {
      this.appStateListener = await App.addListener('appStateChange', ({ isActive }) => {
        const tripId = this.trackedTripId();
        if (!tripId) {
          return;
        }
        if (isActive) {
          this.pausedInBackground.set(false);
          void this.location.startWatching((position) => void this.onFix(tripId, position));
        } else {
          this.pausedInBackground.set(true);
          void this.location.stopWatching();
        }
      });
    } catch {
      // Lifecycle events unavailable in this environment.
    }
  }
}
