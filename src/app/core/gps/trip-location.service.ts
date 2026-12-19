import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { App } from '@capacitor/app';
import { PluginListenerHandle } from '@capacitor/core';
import { TripRepository } from '../../data-access/repositories/trip.repository';
import { newId } from '../../shared/utils/id';
import { SessionStore } from '../auth/session-store';
import { APP_CONFIG } from '../config/app-config';
import { EventLocation } from '../models/event-location';
import { GpsPosition, TripPositionRecord } from '../models/gps-position';
import { Trip } from '../models/trip';
import { Clock } from '../services/clock';
import { TripStore } from '../services/trip-store.service';
import { KeyValueStore } from '../storage/key-value-store';
import { SyncQueueService } from '../sync/sync-queue.service';
import { LocationService } from './location-service';

const SHARED_TRIP_KEY = 'location.sharedTrip';

/** What outlives the app being closed: the driver's choice, and when a position was last noted. */
interface SharedTrip {
  tripId: string;
  lastRecordedAt: number;
}

/** Between departure and arrival; also while an incident holds the trip up on the way. */
export function mayShareLocation(trip: Trip): boolean {
  return (
    (trip.status === 'inTransit' || trip.status === 'delayed' || trip.status === 'incidentReported') &&
    trip.actualDeparture !== null &&
    trip.actualArrival === null
  );
}

/**
 * Trip-scoped use of location:
 * - captures evidence for an event only when the driver has granted permission;
 * - runs optional foreground tracking for ONE active trip, started and stopped explicitly,
 *   paused while the app is in the background and throttled to save battery. It ends by itself
 *   when the trip arrives or is no longer the driver's, and goes on after the app was restarted.
 */
@Injectable({ providedIn: 'root' })
export class TripLocationService {
  private readonly location = inject(LocationService);
  private readonly trips = inject(TripRepository);
  private readonly queue = inject(SyncQueueService);
  private readonly sessions = inject(SessionStore);
  private readonly clock = inject(Clock);
  private readonly config = inject(APP_CONFIG).gps;
  private readonly tripStore = inject(TripStore);
  private readonly store = inject(KeyValueStore);

  private lastRecordedAt = 0;
  private appStateListener: PluginListenerHandle | null = null;

  /** The trip whose position is being shared, or null. Visible in the app header. */
  readonly trackedTripId = signal<string | null>(null);
  readonly isTracking = computed(() => this.trackedTripId() !== null);
  readonly pausedInBackground = signal(false);
  readonly recordedCount = signal(0);

  constructor() {
    inject(DestroyRef).onDestroy(() => void this.stopWatch());
    // Dispatch recorded the arrival, or gave the trip to someone else.
    effect(() => {
      const tripId = this.trackedTripId();
      if (tripId && this.tripStore.loaded() && !this.mayShare(tripId)) {
        untracked(() => void this.stopTracking());
      }
    });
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
    // The trip may have ended while the question was on the screen.
    if (permission !== 'granted' || !this.mayShare(tripId) || !(await this.watchTrip(tripId, 0))) {
      return false;
    }
    await this.remember(tripId);
    return true;
  }

  /** The driver chose to share for the whole trip: the system closing the app does not end that. */
  async resume(): Promise<void> {
    const shared = await this.store.get<SharedTrip>(SHARED_TRIP_KEY);
    if (!shared || this.trackedTripId() || !this.tripStore.loaded()) {
      return;
    }
    if (!this.mayShare(shared.tripId)) {
      await this.store.remove(SHARED_TRIP_KEY);
    } else if ((await this.location.checkPermission()) === 'granted') {
      await this.watchTrip(shared.tripId, shared.lastRecordedAt);
    }
  }

  async stopTracking(): Promise<void> {
    await this.stopWatch();
    await this.store.remove(SHARED_TRIP_KEY);
  }

  private mayShare(tripId: string): boolean {
    const trip = this.tripStore.byId(tripId);
    return trip !== null && mayShareLocation(trip);
  }

  private async remember(tripId: string): Promise<void> {
    if (this.trackedTripId() === tripId) {
      await this.store.set<SharedTrip>(SHARED_TRIP_KEY, { tripId, lastRecordedAt: this.lastRecordedAt });
    }
  }

  private async watchTrip(tripId: string, lastRecordedAt: number): Promise<boolean> {
    // First: the first position can come at once.
    this.trackedTripId.set(tripId);
    this.lastRecordedAt = lastRecordedAt;
    this.recordedCount.set(0);
    if (!(await this.watch(tripId))) {
      await this.stopWatch();
      return false;
    }
    await this.listenToLifecycle();
    return true;
  }

  private async watch(tripId: string): Promise<boolean> {
    const started = await this.location.startWatching((position) => void this.onFix(tripId, position));
    if (started && (this.trackedTripId() !== tripId || this.pausedInBackground())) {
      // Stopped, or sent to the background, while it was starting.
      await this.location.stopWatching();
    } else if (started) {
      // The watch may take minutes to speak; drivers often open the app for a moment only.
      void this.location.getCurrentPosition({ highAccuracy: false }).then((result) => (result.ok ? this.onFix(tripId, result.position) : undefined));
    }
    return started;
  }

  private async stopWatch(): Promise<void> {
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
    await this.remember(tripId);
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
          void this.watch(tripId);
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
