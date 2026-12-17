import { TripPositionRecord } from '../../core/models/gps-position';
import { Trip } from '../../core/models/trip';
import { TripEvent } from '../../core/models/trip-event';

/** Trips assigned to the signed-in driver, their event log and position records. */
export abstract class TripRepository {
  /**
   * Brings the copy on this device up to date, if there is a backend and a connection. The reads
   * below never wait for the network.
   */
  async refresh(force = false): Promise<void> {
    void force;
  }
  abstract listMine(): Promise<Trip[]>;
  abstract getById(id: string): Promise<Trip | null>;
  /**
   * Persists a trip. `expectedVersion` is the version the change was based on;
   * a mismatch raises `ConcurrencyError` instead of silently overwriting newer work.
   */
  abstract save(trip: Trip, expectedVersion: number): Promise<Trip>;
  abstract listEvents(tripId: string): Promise<TripEvent[]>;
  abstract addEvent(event: TripEvent): Promise<void>;
  abstract addPosition(record: TripPositionRecord): Promise<void>;
  abstract listPositions(tripId: string): Promise<TripPositionRecord[]>;
}
