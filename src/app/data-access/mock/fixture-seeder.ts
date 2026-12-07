import { inject, Injectable } from '@angular/core';
import { LocaleFormatService } from '../../core/i18n/locale-format.service';
import { Clock } from '../../core/services/clock';
import { LocalDatabase } from '../../core/storage/local-database';
import { OPERATIONAL_STORES, StoreName } from '../../core/storage/store-schema';
import { dayOffset, shiftFixtureDates } from './fixture-dates';
import { partitionValid } from '../../core/storage/record-guards';

/** Bump when fixture content changes so existing installs are reseeded. */
export const FIXTURE_VERSION = 1;
const SEED_META_ID = 'fixtureSeed';

type FixtureLoader = () => Promise<unknown[]>;

/** Fixtures are bundled as a lazy chunk, loaded only when (re)seeding. */
const FIXTURES: Partial<Record<StoreName, FixtureLoader>> = {
  organizations: () => import('../../../assets/data/organizations.json').then((m) => m.default),
  drivers: () => import('../../../assets/data/drivers.json').then((m) => m.default),
  vehicles: () => import('../../../assets/data/vehicles.json').then((m) => m.default),
  trailers: () => import('../../../assets/data/trailers.json').then((m) => m.default),
  trips: () => import('../../../assets/data/trips.json').then((m) => m.default),
  tripEvents: () => import('../../../assets/data/trip-events.json').then((m) => m.default),
  inspections: () => import('../../../assets/data/inspections.json').then((m) => m.default),
  expenses: () => import('../../../assets/data/expenses.json').then((m) => m.default),
  deliveries: () => import('../../../assets/data/deliveries.json').then((m) => m.default),
  incidents: () => import('../../../assets/data/incidents.json').then((m) => m.default),
  documents: () => import('../../../assets/data/documents.json').then((m) => m.default),
  notifications: () => import('../../../assets/data/notifications.json').then((m) => m.default),
};

export interface SeedReport {
  seeded: boolean;
  malformed: number;
}

/** Seeds IndexedDB from JSON fixtures on first run and on demo reset. */
@Injectable({ providedIn: 'root' })
export class FixtureSeeder {
  private readonly db = inject(LocalDatabase);
  private readonly clock = inject(Clock);
  private readonly format = inject(LocaleFormatService);

  async ensureSeeded(): Promise<SeedReport> {
    const meta = await this.db.get('meta', SEED_META_ID);
    if (meta?.value === FIXTURE_VERSION) {
      return { seeded: false, malformed: 0 };
    }
    return this.reseed();
  }

  /** Discards ALL local operational data (including unsynchronised work) and reloads fixtures. */
  async reseed(): Promise<SeedReport> {
    const { anchorDate } = (await import('../../../assets/data/meta.json')).default;
    const offset = dayOffset(anchorDate, this.format.dayKey(this.clock.now()));
    await this.db.clear(OPERATIONAL_STORES);

    let malformed = 0;
    for (const [store, load] of Object.entries(FIXTURES) as [StoreName, FixtureLoader][]) {
      const records = shiftFixtureDates(await load(), offset);
      const result = partitionValid(store, records);
      malformed += result.malformed;
      await this.db.putMany(store, result.valid);
    }
    await this.db.put('meta', { id: SEED_META_ID, value: FIXTURE_VERSION });
    if (malformed > 0) {
      console.warn(`[seed] ${malformed} malformed fixture record(s) were skipped.`);
    }
    return { seeded: true, malformed };
  }
}
