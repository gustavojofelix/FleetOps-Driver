import { computed, inject, Injectable, signal } from '@angular/core';
import { TripRepository } from '../../data-access/repositories/trip.repository';
import { Trip } from '../models/trip';
import { ACTIVE_TRIP_STATUSES, CLOSED_TRIP_STATUSES, UPCOMING_TRIP_STATUSES } from '../models/trip-status';

export type TripFilter = 'active' | 'upcoming' | 'completed';

/** In-memory view of the driver's trips, refreshed from the repository. */
@Injectable({ providedIn: 'root' })
export class TripStore {
  private readonly repository = inject(TripRepository);

  readonly trips = signal<Trip[]>([]);
  readonly loaded = signal(false);
  readonly error = signal(false);

  /** The trip the driver is working on now. */
  readonly activeTrip = computed(() => this.trips().find((trip) => ACTIVE_TRIP_STATUSES.includes(trip.status)) ?? null);

  /** The next assigned or accepted trip by planned departure. */
  readonly nextTrip = computed(
    () =>
      this.trips()
        .filter((trip) => UPCOMING_TRIP_STATUSES.includes(trip.status))
        .sort((a, b) => a.plannedDeparture.localeCompare(b.plannedDeparture))[0] ?? null,
  );

  /** `force` asks the backend even if the trips were read a moment ago. */
  async load(options: { force?: boolean } = {}): Promise<void> {
    try {
      await this.repository.refresh(options.force ?? false);
      this.trips.set(await this.repository.listMine());
      this.error.set(false);
    } catch {
      this.error.set(true);
    } finally {
      this.loaded.set(true);
    }
  }

  upsert(trip: Trip): void {
    this.trips.update((list) => {
      const index = list.findIndex((candidate) => candidate.id === trip.id);
      if (index === -1) {
        return [...list, trip];
      }
      const next = [...list];
      next[index] = trip;
      return next;
    });
  }

  byId(id: string): Trip | null {
    return this.trips().find((trip) => trip.id === id) ?? null;
  }

  reset(): void {
    this.trips.set([]);
    this.loaded.set(false);
  }
}

export function tripMatchesFilter(trip: Trip, filter: TripFilter): boolean {
  switch (filter) {
    case 'active':
      return ACTIVE_TRIP_STATUSES.includes(trip.status);
    case 'upcoming':
      return UPCOMING_TRIP_STATUSES.includes(trip.status);
    case 'completed':
      return CLOSED_TRIP_STATUSES.includes(trip.status);
  }
}

export function tripMatchesSearch(trip: Trip, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) {
    return true;
  }
  const destination = trip.stops[trip.stops.length - 1];
  return [trip.reference, trip.customerName, destination?.city, destination?.name]
    .filter((value): value is string => Boolean(value))
    .some((value) => value.toLocaleLowerCase().includes(needle));
}
