import { Injectable } from '@angular/core';
import { Preferences } from '@capacitor/preferences';

/** Small persistent settings (theme, language, session pointer). Not for operational data. */
export abstract class KeyValueStore {
  abstract get<T>(key: string): Promise<T | null>;
  abstract set<T>(key: string, value: T): Promise<void>;
  abstract remove(key: string): Promise<void>;
}

/** Capacitor Preferences: SharedPreferences on Android, localStorage on the web. */
@Injectable()
export class PreferencesKeyValueStore extends KeyValueStore {
  private static readonly prefix = 'fleetops.';

  async get<T>(key: string): Promise<T | null> {
    const { value } = await Preferences.get({ key: PreferencesKeyValueStore.prefix + key });
    if (value === null) {
      return null;
    }
    try {
      return JSON.parse(value) as T;
    } catch {
      // A corrupted preference must not break start-up; drop it.
      await this.remove(key);
      return null;
    }
  }

  async set<T>(key: string, value: T): Promise<void> {
    await Preferences.set({ key: PreferencesKeyValueStore.prefix + key, value: JSON.stringify(value) });
  }

  async remove(key: string): Promise<void> {
    await Preferences.remove({ key: PreferencesKeyValueStore.prefix + key });
  }
}

/** In-memory store for tests. */
@Injectable()
export class MemoryKeyValueStore extends KeyValueStore {
  private readonly values = new Map<string, string>();

  async get<T>(key: string): Promise<T | null> {
    const value = this.values.get(key);
    return value === undefined ? null : (JSON.parse(value) as T);
  }

  async set<T>(key: string, value: T): Promise<void> {
    this.values.set(key, JSON.stringify(value));
  }

  async remove(key: string): Promise<void> {
    this.values.delete(key);
  }
}
