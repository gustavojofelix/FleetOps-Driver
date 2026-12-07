import { inject, Injectable } from '@angular/core';
import { SessionStore } from '../../core/auth/session-store';
import { TripPositionRecord } from '../../core/models/gps-position';
import { Trip } from '../../core/models/trip';
import { TripEvent } from '../../core/models/trip-event';
import { LocalDatabase } from '../../core/storage/local-database';
import { AccessDeniedError } from '../../shared/utils/errors';
import { TripRepository } from '../repositories/trip.repository';
import { ScopedCollection } from './scoped-collection';

@Injectable()
export class MockTripRepository extends TripRepository {
  private readonly db = inject(LocalDatabase);
  private readonly sessions = inject(SessionStore);
  private readonly trips = new ScopedCollection(this.db, this.sessions, 'trips', (t, s) => t.driverId === s.driverId);
  private readonly events = new ScopedCollection(this.db, this.sessions, 'tripEvents', (e, s) => e.driverId === s.driverId);
  private readonly positions = new ScopedCollection(this.db, this.sessions, 'positions', (p, s) => p.driverId === s.driverId);

  async listMine(): Promise<Trip[]> {
    return (await this.trips.list()).sort((a, b) => a.plannedDeparture.localeCompare(b.plannedDeparture));
  }

  getById(id: string): Promise<Trip | null> {
    return this.trips.get(id);
  }

  save(trip: Trip, expectedVersion: number): Promise<Trip> {
    return this.trips.saveVersioned(trip, expectedVersion);
  }

  async listEvents(tripId: string): Promise<TripEvent[]> {
    return (await this.events.list())
      .filter((event) => event.tripId === tripId)
      .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  }

  async addEvent(event: TripEvent): Promise<void> {
    await this.assertTripAccess(event.tripId);
    await this.events.insert(event);
  }

  async addPosition(record: TripPositionRecord): Promise<void> {
    await this.assertTripAccess(record.tripId);
    await this.positions.insert(record);
  }

  async listPositions(tripId: string): Promise<TripPositionRecord[]> {
    return (await this.positions.list()).filter((record) => record.tripId === tripId);
  }

  private async assertTripAccess(tripId: string): Promise<void> {
    if (!(await this.trips.get(tripId))) {
      throw new AccessDeniedError();
    }
  }
}
