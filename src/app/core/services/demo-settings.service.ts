import { inject, Injectable, signal } from '@angular/core';
import { KeyValueStore } from '../storage/key-value-store';

/** Developer/demo switches. Visible only in demo mode and clearly labelled in Settings. */
export interface DemoSettings {
  /** Treat the device as offline even when a network is available. */
  forceOffline: boolean;
  /** Make the mock sync adapter answer with temporary server errors. */
  simulateServerErrors: boolean;
  /** Make the mock sync adapter report a version conflict for record updates. */
  simulateConflicts: boolean;
  /** Simulated server latency for the mock sync adapter. */
  latencyMs: number;
}

const DEMO_SETTINGS_KEY = 'demoSettings';

export const DEFAULT_DEMO_SETTINGS: DemoSettings = {
  forceOffline: false,
  simulateServerErrors: false,
  simulateConflicts: false,
  latencyMs: 600,
};

@Injectable({ providedIn: 'root' })
export class DemoSettingsService {
  private readonly store = inject(KeyValueStore);

  readonly settings = signal<DemoSettings>(DEFAULT_DEMO_SETTINGS);

  async init(): Promise<void> {
    const saved = await this.store.get<Partial<DemoSettings>>(DEMO_SETTINGS_KEY);
    if (saved) {
      this.settings.set({ ...DEFAULT_DEMO_SETTINGS, ...saved });
    }
  }

  async update(patch: Partial<DemoSettings>): Promise<void> {
    this.settings.update((current) => ({ ...current, ...patch }));
    await this.store.set(DEMO_SETTINGS_KEY, this.settings());
  }
}
