import { inject, Injectable } from '@angular/core';
import { SessionStore } from '../../core/auth/session-store';
import { DeliveryConfirmation } from '../../core/models/delivery-confirmation';
import { Expense } from '../../core/models/expense';
import { SyncOperation } from '../../core/models/sync-operation';
import { Trip } from '../../core/models/trip';
import { TripTransitionPayload } from '../../core/models/trip-transition';
import { Clock } from '../../core/services/clock';
import { ConnectivityService } from '../../core/services/connectivity.service';
import { AttachmentStore } from '../../core/storage/attachment-store';
import { LocalDatabase } from '../../core/storage/local-database';
import { OPERATIONAL_STORES, StoreName } from '../../core/storage/store-schema';
import { BackendError, DriverBackend, RemoteProfile } from './driver-backend';
import {
  localDeliveryId,
  localExpenseId,
  mapDelivery,
  mapDriver,
  mapExpense,
  mapOrganization,
  mapTrailer,
  mapTrip,
  mapVehicle,
} from './remote-mapping';

/** A slow network must not keep a screen waiting: what is on the device is shown instead. */
export const REQUEST_TIMEOUT_MS = 12_000;
/** Screens ask for the same data several times while they load; one request serves them all. */
const FRESH_FOR_MS = 5_000;

/**
 * Reads the driver's profile, trips, deliveries and expenses from the backend into the local database, where the
 * repositories (and an offline phone) read them. Without a connection nothing changes and the
 * last copy stays in use. A trip with steps the server has not received yet keeps the version of
 * this phone; once they are settled, the server's version replaces it. The same goes for a
 * delivery or an expense still to be sent, and for the driver's drafts.
 */
@Injectable({ providedIn: 'root' })
export class LiveData {
  private readonly backend = inject(DriverBackend);
  private readonly db = inject(LocalDatabase);
  private readonly sessions = inject(SessionStore);
  private readonly connectivity = inject(ConnectivityService);
  private readonly clock = inject(Clock);
  private readonly attachments = inject(AttachmentStore);

  private profilePull: Promise<void> | null = null;
  private tripsPull: Promise<void> | null = null;
  private expensesPull: Promise<void> | null = null;
  private profileAt = 0;
  private tripsAt = 0;
  private expensesAt = 0;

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

  /** Brings the driver's trips and their deliveries up to date, if a connection allows. */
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
      await this.pullDeliveries();
    }).finally(() => (this.tripsPull = null));
    return this.tripsPull;
  }

  private async pullDeliveries(): Promise<void> {
    const owner = this.sessions.require();
    const before = await this.localDeliveries();
    const remote = await withTimeout(this.backend.deliveries());
    const after = await this.localDeliveries();
    const kept = [...after.deliveries.values()].filter(
      (delivery) =>
        // Another driver of this phone has not sent it yet.
        delivery.driverId !== owner.driverId ||
        // Waiting before the request, or recorded while it ran: the answer may not include it.
        before.unsettled.has(delivery.id) ||
        after.unsettled.has(delivery.id) ||
        !before.deliveries.has(delivery.id),
    );
    const keptIds = new Set(kept.map((delivery) => delivery.id));
    await this.db.replaceAll('deliveries', [
      ...kept,
      ...remote
        .filter(({ id }) => !keptIds.has(localDeliveryId(id)))
        .map((delivery) => mapDelivery(delivery, owner, after.deliveries.get(localDeliveryId(delivery.id)))),
    ]);
  }

  /** Asks for the expenses again even if they were just read. */
  async reloadExpenses(): Promise<void> {
    await this.expensesPull;
    this.expensesAt = 0;
    await this.refreshExpenses();
  }

  /** Brings the driver's expenses and fuel records up to date, if a connection allows. */
  refreshExpenses(): Promise<void> {
    if (this.isFresh(this.expensesAt)) {
      return Promise.resolve();
    }
    this.expensesPull ??= this.pull(async () => {
      const owner = this.sessions.require();
      const before = await this.localExpenses();
      const remote = new Map(
        (await withTimeout(this.backend.expenses())).map((expense) => [
          localExpenseId(expense.id),
          expense,
        ]),
      );
      const after = await this.localExpenses();
      const staysLocal = (expense: Expense): boolean => {
        const theirs = remote.get(expense.id);
        return (
          // Another driver of this phone left it unfinished.
          expense.driverId !== owner.driverId ||
          // Waiting before the request, or recorded while it ran: the answer may not include it.
          before.unsettled.has(expense.id) ||
          after.unsettled.has(expense.id) ||
          expense.version !== before.expenses.get(expense.id)?.version ||
          // A draft, until the office closes what it corrects (or deletes it).
          (expense.status === 'draft' &&
            (theirs
              ? theirs.status === 'pending' || theirs.status === 'rejected'
              : expense.submittedAt === null))
        );
      };
      const kept = [...after.expenses.values()].filter(staysLocal);
      const keptIds = new Set(kept.map((expense) => expense.id));
      await this.db.replaceAll('expenses', [
        ...kept,
        ...[...remote]
          .filter(([id]) => !keptIds.has(id))
          .map(([id, expense]) => mapExpense(expense, owner, after.expenses.get(id) ?? null)),
      ]);
      this.expensesAt = this.clock.now().getTime();
    }).finally(() => (this.expensesPull = null));
    return this.expensesPull;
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
   * Forgets everything read for a driver: on sign-out, and before another driver signs in. What
   * exists only on this phone stays (steps, deliveries and expenses not sent yet with their files,
   * drafts), for when the driver who recorded it signs in again.
   */
  async clear(): Promise<void> {
    const { deliveries, unsettled: unsettledDeliveries } = await this.localDeliveries();
    const keptDeliveries = [...deliveries.values()].filter(({ id }) => unsettledDeliveries.has(id));
    const { expenses, unsettled } = await this.localExpenses();
    const kept = [...expenses.values()].filter(
      (expense) => expense.status === 'draft' || unsettled.has(expense.id),
    );
    await this.forget(
      OPERATIONAL_STORES.filter((store) => !['syncQueue', 'deliveries', 'expenses', 'attachments'].includes(store)),
    );
    await this.db.replaceAll('expenses', kept);
    await this.db.replaceAll('deliveries', keptDeliveries);
    await this.attachments.keepOnly([
      ...kept.flatMap((expense) => expense.receipt ?? []),
      ...keptDeliveries.flatMap(({ signature, photos }) => [...(signature ? [signature] : []), ...photos]),
    ]);
    for (const operation of await this.db.getAll('syncQueue')) {
      if (!isUnsettled(operation)) {
        await this.db.delete('syncQueue', operation.id);
      }
    }
  }

  /** Nothing of the company stays on the phone, sent or not. */
  private async wipe(): Promise<void> {
    await this.forget(OPERATIONAL_STORES);
    await this.attachments.keepOnly([]);
  }

  private async forget(stores: readonly StoreName[]): Promise<void> {
    this.profileAt = 0;
    this.tripsAt = 0;
    this.expensesAt = 0;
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

  /** The expenses on this phone, and which of them the server may not have as they are here. */
  private async localExpenses(): Promise<{ expenses: Map<string, Expense>; unsettled: Set<string> }> {
    return {
      expenses: new Map((await this.db.getAll('expenses')).map((expense) => [expense.id, expense])),
      unsettled: await this.unsettled('expense'),
    };
  }

  private async localDeliveries(): Promise<{ deliveries: Map<string, DeliveryConfirmation>; unsettled: Set<string> }> {
    return {
      deliveries: new Map((await this.db.getAll('deliveries')).map((delivery) => [delivery.id, delivery])),
      unsettled: await this.unsettled('delivery'),
    };
  }

  private async unsettled(entityType: 'expense' | 'delivery'): Promise<Set<string>> {
    const operations = await this.db.getAll('syncQueue');
    return new Set(
      operations.filter((op) => op.entityType === entityType && isUnsettled(op)).map((op) => op.entityId),
    );
  }

  private async pull(work: () => Promise<void>): Promise<void> {
    if (!this.connectivity.online()) {
      return;
    }
    try {
      await work();
    } catch (error) {
      if (error instanceof BackendError && error.failure === 'noDriverAccess') {
        await this.wipe();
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

export function withTimeout<T>(request: Promise<T>, ms = REQUEST_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new BackendError('unavailable')), ms);
  });
  return Promise.race([request, timeout]).finally(() => clearTimeout(timer));
}

function isUnsent(operation: SyncOperation): boolean {
  return ['pending', 'inProgress', 'failed'].includes(operation.status);
}

/** Also what the server refused: an expense the driver has to correct, a delivery only this phone has. */
function isUnsettled(operation: SyncOperation): boolean {
  return isUnsent(operation) || (['expense', 'delivery'].includes(operation.entityType) && operation.status === 'rejected');
}

function uniqueById<T extends { id: string }>(records: readonly T[]): T[] {
  return [...new Map(records.map((record) => [record.id, record])).values()];
}
