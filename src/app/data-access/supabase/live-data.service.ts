import { inject, Injectable } from '@angular/core';
import { SessionStore } from '../../core/auth/session-store';
import { Clock } from '../../core/services/clock';
import { ConnectivityService } from '../../core/services/connectivity.service';
import { LocalDatabase } from '../../core/storage/local-database';
import { OPERATIONAL_STORES } from '../../core/storage/store-schema';
import { BackendError, DriverBackend, RemoteProfile } from './driver-backend';
import { mapDriver, mapOrganization, mapTrailer, mapTrip, mapVehicle } from './remote-mapping';

/** A slow network must not keep a screen waiting: what is on the device is shown instead. */
export const PULL_TIMEOUT_MS = 12_000;
/** Screens ask for the same data several times while they load; one request serves them all. */
const FRESH_FOR_MS = 5_000;

/**
 * Reads the driver's profile and trips from the backend into the local database, where the
 * repositories (and an offline phone) read them. Without a connection nothing changes and the
 * last copy stays in use.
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
      await this.storeProfile(await this.timed(this.backend.profile()));
    }).finally(() => (this.profilePull = null));
    return this.profilePull;
  }

  /** Brings the driver's trips up to date, if a connection allows. */
  refreshTrips(): Promise<void> {
    if (this.isFresh(this.tripsAt)) {
      return Promise.resolve();
    }
    this.tripsPull ??= this.pull(async () => {
      const owner = this.sessions.require();
      const trips = await this.timed(this.backend.trips());
      // The whole list replaces the copy: a trip given to someone else must disappear.
      await this.db.clear(['trips']);
      await this.db.putMany(
        'trips',
        trips.map((trip) => mapTrip(trip, owner)),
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

  /** Forgets everything read for a driver: on sign-out, and before another driver signs in. */
  async clear(): Promise<void> {
    this.profileAt = 0;
    this.tripsAt = 0;
    await this.db.clear(OPERATIONAL_STORES);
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
        await this.clear();
        return;
      }
      if (!(error instanceof BackendError)) {
        throw error;
      }
      // No connection or a failing server: the copy on the device stays in use.
    }
  }

  private timed<T>(request: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new BackendError('unavailable')), PULL_TIMEOUT_MS);
    });
    return Promise.race([request, timeout]).finally(() => clearTimeout(timer));
  }

  private isFresh(at: number): boolean {
    return at > 0 && this.clock.now().getTime() - at < FRESH_FOR_MS;
  }
}

function uniqueById<T extends { id: string }>(records: readonly T[]): T[] {
  return [...new Map(records.map((record) => [record.id, record])).values()];
}
