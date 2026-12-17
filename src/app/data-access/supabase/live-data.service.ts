import { inject, Injectable } from '@angular/core';
import { SessionStore } from '../../core/auth/session-store';
import { SyncOperation } from '../../core/models/sync-operation';
import { Trip } from '../../core/models/trip';
import { TripTransitionPayload } from '../../core/models/trip-transition';
import { Clock } from '../../core/services/clock';
import { ConnectivityService } from '../../core/services/connectivity.service';
import { LocalDatabase } from '../../core/storage/local-database';
import { OPERATIONAL_STORES, StoreName } from '../../core/storage/store-schema';
import { BackendError, DriverBackend, RemoteProfile } from './driver-backend';
import { mapDriver, mapOrganization, mapTrailer, mapTrip, mapVehicle } from './remote-mapping';

/** A slow network must not keep a screen waiting: what is on the device is shown instead. */
export const REQUEST_TIMEOUT_MS = 12_000;
/** Screens ask for the same data several times while they load; one request serves them all. */
const FRESH_FOR_MS = 5_000;

/**
 * Reads the driver's profile and trips from the backend into the local database, where the
 * repositories (and an offline phone) read them. Without a connection nothing changes and the
 * last copy stays in use. A trip with steps the server has not received yet keeps the version of
 * this phone; once they are settled, the server's version replaces it.
 */
@Injectable({ providedIn: 'root' })
export class LiveData {
  private readonly backend = inject(DriverBackend);
  private readonly db = inject(LocalDatabase);
  private readonly sessions = inject(SessionStore);
  private readonly connectivity = inject(ConnectivityService);
  private readonly clock = inject(Clock);

  private profilePull: Promise<void> | null = null;
  private tripsPull: Promise<void> | null = null;
  private profileAt = 0;
  private tripsAt = 0;

  /** Brings the driver, the company and the assigned vehicle up to date, if a connection allows. */
  refreshProfile(): Promise<void> {
    if (this.isFresh(this.profileAt)) {
      return Promise.resolve();
    }
    this.profilePull ??= this.pull(async () => {
      await this.storeProfile(await withTimeout(this.backend.profile()));
    }).finally(() => (this.profilePull = null));
    return this.profilePull;
  }

  /** Asks for the trips again even if they were just read: something on the server is different. */
  async reloadTrips(): Promise<void> {
    await this.tripsPull;
    this.tripsAt = 0;
    await this.refreshTrips();
  }

  /** Brings the driver's trips up to date, if a connection allows. */
  refreshTrips(): Promise<void> {
    if (this.isFresh(this.tripsAt)) {
      return Promise.resolve();
    }
    this.tripsPull ??= this.pull(async () => {
      const owner = this.sessions.require();
      const before = await this.localTrips();
      const trips = await withTimeout(this.backend.trips());
      const after = await this.localTrips();
      const keepLocal = (id: string): Trip | null => {
        // Waiting before the request, or recorded while it ran: the answer may not include it.
        const unsent = after.unsent.get(id) ?? before.unsent.get(id);
        const local = after.trips.get(id);
        const changed = local !== undefined && local.version !== before.trips.get(id)?.version;
        return unsent || changed ? (local ?? unsent ?? null) : null;
      };
      // The whole list replaces the copy: a trip given to someone else must disappear.
      await this.db.replaceAll(
        'trips',
        trips.map((trip) => keepLocal(trip.id) ?? mapTrip(trip, owner)),
      );
      await this.db.putMany(
        'vehicles',
        uniqueById(trips.map((trip) => mapVehicle(trip.vehicle, owner.organizationId))),
      );
      await this.db.putMany(
        'trailers',
        uniqueById(
          trips.flatMap((trip) =>
            trip.trailer ? [mapTrailer(trip.trailer, owner.organizationId)] : [],
          ),
        ),
      );
      this.tripsAt = this.clock.now().getTime();
    }).finally(() => (this.tripsPull = null));
    return this.tripsPull;
  }

  async storeProfile(profile: RemoteProfile): Promise<void> {
    const organizationId = profile.driver.organizationId;
    const organization = mapOrganization(profile);
    await this.db.put('drivers', mapDriver(profile));
    if (organization) {
      await this.db.put('organizations', organization);
    }
    if (profile.vehicle) {
      await this.db.put('vehicles', mapVehicle(profile.vehicle, organizationId));
    }
    if (profile.trailer) {
      await this.db.put('trailers', mapTrailer(profile.trailer, organizationId));
    }
    this.profileAt = this.clock.now().getTime();
  }

  /**
   * Forgets everything read for a driver: on sign-out, and before another driver signs in. Steps
   * not sent yet stay: they are sent when the driver who recorded them signs in again.
   */
  async clear(): Promise<void> {
    await this.forget(OPERATIONAL_STORES.filter((store) => store !== 'syncQueue'));
    for (const operation of await this.db.getAll('syncQueue')) {
      if (!isUnsent(operation)) {
        await this.db.delete('syncQueue', operation.id);
      }
    }
  }

  private async forget(stores: readonly StoreName[]): Promise<void> {
    this.profileAt = 0;
    this.tripsAt = 0;
    await this.db.clear(stores);
  }

  /** The trips on this phone, and the latest version of each trip with steps still to be sent. */
  private async localTrips(): Promise<{ trips: Map<string, Trip>; unsent: Map<string, Trip> }> {
    const { driverId } = this.sessions.require();
    const operations = (await this.db.getAll('syncQueue'))
      .filter((op) => op.entityType === 'trip' && op.driverId === driverId && isUnsent(op))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return {
      trips: new Map((await this.db.getAll('trips')).map((trip) => [trip.id, trip])),
      unsent: new Map(
        operations.map((op) => [op.entityId, (op.payload as TripTransitionPayload).trip]),
      ),
    };
  }

  private async pull(work: () => Promise<void>): Promise<void> {
    if (!this.connectivity.online()) {
      return;
    }
    try {
      await work();
    } catch (error) {
      if (error instanceof BackendError && error.failure === 'noDriverAccess') {
        // Access was taken away: nothing of the company stays on the phone.
        await this.forget(OPERATIONAL_STORES);
        return;
      }
      if (error instanceof BackendError && error.failure === 'loginExpired') {
        // The same driver may sign in again: what was not sent waits for that.
        await this.clear();
        return;
      }
      if (!(error instanceof BackendError)) {
        throw error;
      }
      // No connection or a failing server: the copy on the device stays in use.
    }
  }

  private isFresh(at: number): boolean {
    return at > 0 && this.clock.now().getTime() - at < FRESH_FOR_MS;
  }
}

export function withTimeout<T>(request: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new BackendError('unavailable')), REQUEST_TIMEOUT_MS);
  });
  return Promise.race([request, timeout]).finally(() => clearTimeout(timer));
}

function isUnsent(operation: SyncOperation): boolean {
  return ['pending', 'inProgress', 'failed'].includes(operation.status);
}

function uniqueById<T extends { id: string }>(records: readonly T[]): T[] {
  return [...new Map(records.map((record) => [record.id, record])).values()];
}
