import { inject, Injectable } from '@angular/core';
import { SessionStore } from '../../core/auth/session-store';
import { AttachmentRef } from '../../core/models/attachment-ref';
import { EntityType } from '../../core/models/entity-ref';
import { Expense } from '../../core/models/expense';
import { SyncOperation } from '../../core/models/sync-operation';
import { Trip } from '../../core/models/trip';
import { TripTransitionPayload } from '../../core/models/trip-transition';
import { Clock } from '../../core/services/clock';
import { ConnectivityService } from '../../core/services/connectivity.service';
import { AttachmentStore } from '../../core/storage/attachment-store';
import { LocalDatabase } from '../../core/storage/local-database';
import { OPERATIONAL_STORES, StoreName, StoreRecordMap } from '../../core/storage/store-schema';
import { BackendError, DriverBackend, RemoteProfile } from './driver-backend';
import {
  localDeliveryId,
  localExpenseId,
  localIncidentId,
  localInspectionId,
  mapDelivery,
  mapDocument,
  mapDriver,
  mapExpense,
  mapIncident,
  mapInspection,
  mapNotification,
  mapOrganization,
  mapTrailer,
  mapTrip,
  mapVehicle,
} from './remote-mapping';

/** A slow network must not keep a screen waiting: what is on the device is shown instead. */
export const REQUEST_TIMEOUT_MS = 12_000;
/** A scanned document over a slow network. */
const DOWNLOAD_TIMEOUT_MS = 60_000;
/** Screens ask for the same data several times while they load; one request serves them all. */
const FRESH_FOR_MS = 5_000;

/** Records read together with the trips, and the operations that send them. */
const TRIP_RECORDS = {
  deliveries: 'delivery',
  incidents: 'incident',
  inspections: 'inspection',
} as const satisfies Partial<Record<StoreName, EntityType>>;
type TripRecordStore = keyof typeof TRIP_RECORDS;

/** Records that exist only on this phone while the server has not taken them, or has refused them. */
const DRIVER_RECORDS: readonly EntityType[] = ['expense', ...Object.values(TRIP_RECORDS)];

/**
 * Reads the driver's profile, trips, deliveries, inspections, incidents, expenses, documents and
 * notifications from the backend into the local database, where the repositories (and an offline
 * phone) read them. Without a connection nothing changes and the
 * last copy stays in use. A trip with steps the server has not received yet keeps the version of
 * this phone; once they are settled, the server's version replaces it. The same goes for a
 * record of the driver still to be sent, and for the driver's drafts.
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
  private documentsPull: Promise<void> | null = null;
  private notificationsPull: Promise<void> | null = null;
  private profileAt = 0;
  private tripsAt = 0;
  private expensesAt = 0;
  private documentsAt = 0;
  private notificationsAt = 0;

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

  /**
   * Brings the driver's trips up to date, and the deliveries, inspections and incidents with
   * them, if a connection allows.
   */
  refreshTrips(): Promise<void> {
    // While a request is under way the trips may be here already, but not what belongs to them.
    if (!this.tripsPull && this.isFresh(this.tripsAt)) {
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
      await this.pullTripRecords();
    }).finally(() => (this.tripsPull = null));
    return this.tripsPull;
  }

  private async pullTripRecords(): Promise<void> {
    const owner = this.sessions.require();
    // Asked for at the same time; nothing is stored unless all three arrive.
    const store = await Promise.all([
      this.readRecords('deliveries', () => this.backend.deliveries(), localDeliveryId, (remote, local) =>
        mapDelivery(remote, owner, local),
      ),
      this.readRecords('incidents', () => this.backend.incidents(), localIncidentId, (remote, local) =>
        mapIncident(remote, owner, local),
      ),
      this.readRecords('inspections', () => this.backend.inspections(), localInspectionId, (remote, local) =>
        mapInspection(remote, owner, local),
      ),
    ]);
    for (const storeRecords of store) {
      await storeRecords();
    }
  }

  /** Waits for the records of the server; what it answers puts them in place of the copy here. */
  private async readRecords<S extends TripRecordStore, R extends { id: string }>(
    store: S,
    read: () => Promise<R[]>,
    localId: (remoteId: string) => string,
    map: (remote: R, local: StoreRecordMap[S] | null) => StoreRecordMap[S],
  ): Promise<() => Promise<void>> {
    const { driverId } = this.sessions.require();
    const before = await this.localRecords(store);
    const remote = await withTimeout(read());
    return async () => {
      const after = await this.localRecords(store);
      const kept = [...after.records.values()].filter(
        (record) =>
          // Another driver of this phone has not sent it yet.
          record.driverId !== driverId ||
          // Waiting before the request, or recorded while it ran: the answer may not include it.
          before.unsettled.has(record.id) ||
          after.unsettled.has(record.id) ||
          record.version !== before.records.get(record.id)?.version ||
          isDraft(record),
      );
      const keptIds = new Set(kept.map(({ id }) => id));
      await this.db.replaceAll(store, [
        ...kept,
        ...remote
          .filter(({ id }) => !keptIds.has(localId(id)))
          .map((record) => map(record, after.records.get(localId(record.id)) ?? null)),
      ]);
    };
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

  /** Brings the driver's documents up to date, if a connection allows. Their files only when opened. */
  refreshDocuments(): Promise<void> {
    if (this.isFresh(this.documentsAt)) {
      return Promise.resolve();
    }
    this.documentsPull ??= this.pull(async () => {
      const { organizationId } = this.sessions.require();
      const remote = await withTimeout(this.backend.documents());
      const known = new Map((await this.db.getAll('documents')).map((document) => [document.id, document]));
      const documents = remote.map((document) => mapDocument(document, organizationId, known.get(document.id) ?? null));
      await this.db.replaceAll('documents', documents);
      const kept = new Set(documents.map(({ localFile }) => localFile?.id));
      for (const { localFile } of known.values()) {
        if (localFile && !kept.has(localFile.id)) {
          await this.attachments.remove(localFile);
        }
      }
      this.documentsAt = this.clock.now().getTime();
    }).finally(() => (this.documentsPull = null));
    return this.documentsPull;
  }

  /** The file of a document: the copy on this phone, or the company's, which then stays here. */
  async documentFile(id: string): Promise<AttachmentRef | null> {
    const document = await this.db.get('documents', id);
    if (!document?.file?.path || document.localFile) {
      return document?.localFile ?? null;
    }
    if (!this.connectivity.online()) {
      return null;
    }
    const { path, mimeType } = document.file;
    const blob = await withTimeout(this.backend.downloadFile(path), DOWNLOAD_TIMEOUT_MS).catch(() => null);
    if (!blob) {
      return null;
    }
    const localFile = await this.attachments.save(new Blob([blob], { type: mimeType }), 'document');
    // The list may have been read again, or the driver signed out, while it was on its way.
    const now = await this.db.get('documents', id);
    if (now?.file?.path !== path) {
      await this.attachments.remove(localFile);
      return null;
    }
    await this.db.put('documents', { ...now, localFile });
    return localFile;
  }

  /** Brings what the office has to tell up to date, and tells it what was read here meanwhile. */
  refreshNotifications(): Promise<void> {
    if (this.isFresh(this.notificationsAt)) {
      return Promise.resolve();
    }
    this.notificationsPull ??= this.pull(async () => {
      const owner = this.sessions.require();
      const remote = await withTimeout(this.backend.notifications());
      const local = new Map((await this.db.getAll('notifications')).map((notification) => [notification.id, notification]));
      const notifications = remote.flatMap((item) => mapNotification(item, owner, local.get(item.id) ?? null) ?? []);
      await this.db.replaceAll('notifications', [
        // Made on this phone: a record that could not be sent.
        ...[...local.values()].filter(({ id }) => isLocalNotification(id)),
        ...notifications,
      ]);
      this.notificationsAt = this.clock.now().getTime();
      const unread = new Set(remote.filter(({ readAt }) => !readAt).map(({ id }) => id));
      await this.sendRead(notifications.filter(({ id, readAt }) => readAt && unread.has(id)).map(({ id }) => id));
    }).finally(() => (this.notificationsPull = null));
    return this.notificationsPull;
  }

  /** Read on this phone. Without a connection the next refresh tells the office. */
  notificationsRead(ids: readonly string[]): Promise<void> {
    return this.pull(() => this.sendRead(ids.filter((id) => !isLocalNotification(id))));
  }

  private async sendRead(ids: readonly string[]): Promise<void> {
    if (ids.length) {
      await withTimeout(this.backend.markNotificationsRead(ids));
    }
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
   * exists only on this phone stays (steps and records not sent yet with their files, drafts), for when the driver who recorded it signs in again.
   */
  async clear(): Promise<void> {
    const deliveries = await this.onlyHere('deliveries');
    const incidents = await this.onlyHere('incidents');
    const inspections = await this.onlyHere('inspections');
    const { expenses, unsettled } = await this.localExpenses();
    const kept = [...expenses.values()].filter(
      (expense) => expense.status === 'draft' || unsettled.has(expense.id),
    );
    await this.forget(
      OPERATIONAL_STORES.filter(
        (store) => !['syncQueue', 'expenses', 'attachments', ...Object.keys(TRIP_RECORDS)].includes(store),
      ),
    );
    await this.db.replaceAll('expenses', kept);
    await this.db.replaceAll('deliveries', deliveries);
    await this.db.replaceAll('incidents', incidents);
    await this.db.replaceAll('inspections', inspections);
    await this.attachments.keepOnly([
      ...kept.flatMap((expense) => expense.receipt ?? []),
      ...deliveries.flatMap(({ signature, photos }) => [...(signature ? [signature] : []), ...photos]),
      ...incidents.flatMap(({ photos }) => photos),
      ...inspections.flatMap(({ items }) => items.flatMap(({ photos }) => photos)),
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
    this.documentsAt = 0;
    this.notificationsAt = 0;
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

  private async localRecords<S extends TripRecordStore>(
    store: S,
  ): Promise<{ records: Map<string, StoreRecordMap[S]>; unsettled: Set<string> }> {
    return {
      records: new Map((await this.db.getAll(store)).map((record) => [record.id, record])),
      unsettled: await this.unsettled(TRIP_RECORDS[store]),
    };
  }

  /** The records the server does not have: not sent, refused, or still a draft. */
  private async onlyHere<S extends TripRecordStore>(store: S): Promise<StoreRecordMap[S][]> {
    const { records, unsettled } = await this.localRecords(store);
    return [...records.values()].filter((record) => unsettled.has(record.id) || isDraft(record));
  }

  private async unsettled(entityType: EntityType): Promise<Set<string>> {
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

function isLocalNotification(id: string): boolean {
  return id.startsWith('ntf-');
}

function isUnsent(operation: SyncOperation): boolean {
  return ['pending', 'inProgress', 'failed'].includes(operation.status);
}

/** An inspection the driver has not finished. */
function isDraft(record: object): boolean {
  return 'status' in record && record.status === 'draft';
}

/** Also what the server refused: an expense the driver has to correct, a record only this phone has. */
function isUnsettled(operation: SyncOperation): boolean {
  return isUnsent(operation) || (DRIVER_RECORDS.includes(operation.entityType) && operation.status === 'rejected');
}

function uniqueById<T extends { id: string }>(records: readonly T[]): T[] {
  return [...new Map(records.map((record) => [record.id, record])).values()];
}
