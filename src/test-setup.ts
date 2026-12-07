import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach } from 'vitest';

// A fresh in-memory IndexedDB for every test keeps suites isolated.
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
