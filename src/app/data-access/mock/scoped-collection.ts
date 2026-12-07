import { SessionStore } from '../../core/auth/session-store';
import { DriverSession } from '../../core/models/session';
import { LocalDatabase } from '../../core/storage/local-database';
import { StoreName, StoreRecordMap } from '../../core/storage/store-schema';
import { AccessDeniedError, ConcurrencyError } from '../../shared/utils/errors';
import { partitionValid } from '../../core/storage/record-guards';

interface TenantRecord {
  id: string;
  organizationId: string;
}

interface VersionedRecord extends TenantRecord {
  version: number;
}

type TenantStore = {
  [S in StoreName]: StoreRecordMap[S] extends TenantRecord ? S : never;
}[StoreName];

/**
 * Local data access scoped to the current session: records from other organisations
 * are invisible, and `ownedBy` restricts records to the signed-in driver.
 *
 * This emulates the Row Level Security policies the Supabase backend must enforce.
 * It is a client-side convenience, not a security boundary.
 */
export class ScopedCollection<S extends TenantStore> {
  constructor(
    private readonly db: LocalDatabase,
    private readonly sessions: SessionStore,
    private readonly store: S,
    private readonly ownedBy: (record: StoreRecordMap[S], session: DriverSession) => boolean,
  ) {}

  async list(): Promise<StoreRecordMap[S][]> {
    const session = this.sessions.require();
    const { valid, malformed } = partitionValid(this.store, await this.db.getAll(this.store));
    if (malformed > 0) {
      console.warn(`[data] Skipped ${malformed} malformed record(s) in "${this.store}".`);
    }
    return valid.filter((record) => this.visible(record, session));
  }

  async get(id: string): Promise<StoreRecordMap[S] | null> {
    const session = this.sessions.require();
    const { valid } = partitionValid(this.store, [await this.db.get(this.store, id)].filter(Boolean));
    const record = valid[0];
    return record && this.visible(record, session) ? record : null;
  }

  /** Inserts a record owned by the current session. */
  async insert(record: StoreRecordMap[S]): Promise<void> {
    this.assertWritable(record);
    await this.db.put(this.store, record);
  }

  /**
   * Saves a versioned record. `expectedVersion` null = create.
   * Fails with `ConcurrencyError` when the stored version moved on.
   */
  async saveVersioned(
    record: StoreRecordMap[S] & VersionedRecord,
    expectedVersion: number | null,
  ): Promise<StoreRecordMap[S]> {
    this.assertWritable(record);
    const existing = (await this.db.get(this.store, record.id)) as (StoreRecordMap[S] & VersionedRecord) | null;
    if (existing && !this.visible(existing, this.sessions.require())) {
      throw new AccessDeniedError();
    }
    const currentVersion = existing?.version ?? null;
    if (currentVersion !== expectedVersion) {
      throw new ConcurrencyError(record.id, expectedVersion ?? 0, currentVersion ?? 0);
    }
    const next = { ...record, version: (currentVersion ?? 0) + 1 };
    await this.db.put(this.store, next);
    return next;
  }

  private assertWritable(record: StoreRecordMap[S]): void {
    if (!this.visible(record, this.sessions.require())) {
      throw new AccessDeniedError();
    }
  }

  private visible(record: StoreRecordMap[S], session: DriverSession): boolean {
    return (record as TenantRecord).organizationId === session.organizationId && this.ownedBy(record, session);
  }
}
