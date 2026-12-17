import { inject, Injectable } from '@angular/core';
import { IDBPDatabase, openDB } from 'idb';
import { APP_CONFIG } from '../config/app-config';
import { STORE_NAMES, StoreName, StoreRecordMap } from './store-schema';

export const DATABASE_NAME = 'fleetops-driver';
/** What was read from the backend is kept apart from demo fixtures, so the two never mix. */
export const LIVE_DATABASE_NAME = 'fleetops-driver-live';
/** Bump when stores change; add an explicit migration step in `upgrade`. */
export const DATABASE_VERSION = 1;

/**
 * Thin typed wrapper over IndexedDB. Holds structured operational data and the sync queue.
 * Data sets are small (one driver's work), so queries filter in memory after `getAll`.
 */
@Injectable({ providedIn: 'root' })
export class LocalDatabase {
  private dbPromise: Promise<IDBPDatabase> | null = null;

  /** Overridable for tests so each suite gets an isolated database. */
  databaseName = inject(APP_CONFIG).demoMode ? DATABASE_NAME : LIVE_DATABASE_NAME;

  private db(): Promise<IDBPDatabase> {
    this.dbPromise ??= openDB(this.databaseName, DATABASE_VERSION, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          for (const name of STORE_NAMES) {
            if (!db.objectStoreNames.contains(name)) {
              db.createObjectStore(name, { keyPath: 'id' });
            }
          }
        }
      },
      blocking: () => {
        // Another tab wants a newer schema: release our connection.
        void this.close();
      },
    });
    return this.dbPromise;
  }

  async getAll<S extends StoreName>(store: S): Promise<StoreRecordMap[S][]> {
    return (await (await this.db()).getAll(store)) as StoreRecordMap[S][];
  }

  async get<S extends StoreName>(store: S, id: string): Promise<StoreRecordMap[S] | null> {
    return ((await (await this.db()).get(store, id)) as StoreRecordMap[S] | undefined) ?? null;
  }

  async put<S extends StoreName>(store: S, value: StoreRecordMap[S]): Promise<void> {
    await (await this.db()).put(store, value);
  }

  /** Writes a record only if it is still there. Returns whether it was. */
  async putExisting<S extends StoreName>(store: S, value: StoreRecordMap[S]): Promise<boolean> {
    const tx = (await this.db()).transaction(store, 'readwrite');
    const exists = (await tx.store.getKey(value.id)) !== undefined;
    if (exists) {
      await tx.store.put(value);
    }
    await tx.done;
    return exists;
  }

  async putMany<S extends StoreName>(store: S, values: readonly StoreRecordMap[S][]): Promise<void> {
    const tx = (await this.db()).transaction(store, 'readwrite');
    await Promise.all([...values.map((value) => tx.store.put(value)), tx.done]);
  }

  /** Replaces everything in a store at once: no reader finds it empty in between. */
  async replaceAll<S extends StoreName>(
    store: S,
    values: readonly StoreRecordMap[S][],
  ): Promise<void> {
    const tx = (await this.db()).transaction(store, 'readwrite');
    await Promise.all([
      tx.store.clear(),
      ...values.map((value) => tx.store.put(value)),
      tx.done,
    ]);
  }

  async delete(store: StoreName, id: string): Promise<void> {
    await (await this.db()).delete(store, id);
  }

  async clear(stores: readonly StoreName[]): Promise<void> {
    const tx = (await this.db()).transaction([...stores], 'readwrite');
    await Promise.all([...stores.map((name) => tx.objectStore(name).clear()), tx.done]);
  }

  async close(): Promise<void> {
    if (this.dbPromise) {
      const db = await this.dbPromise;
      db.close();
      this.dbPromise = null;
    }
  }
}
