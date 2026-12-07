import { inject, Injectable } from '@angular/core';
import { SessionStore } from '../../core/auth/session-store';
import { Trailer } from '../../core/models/trailer';
import { Vehicle } from '../../core/models/vehicle';
import { LocalDatabase } from '../../core/storage/local-database';
import { VehicleRepository } from '../repositories/vehicle.repository';
import { ScopedCollection } from './scoped-collection';

@Injectable()
export class MockVehicleRepository extends VehicleRepository {
  private readonly db = inject(LocalDatabase);
  private readonly sessions = inject(SessionStore);
  private readonly vehicles = new ScopedCollection(this.db, this.sessions, 'vehicles', () => true);
  private readonly trailers = new ScopedCollection(this.db, this.sessions, 'trailers', () => true);

  getVehicle(id: string): Promise<Vehicle | null> {
    return this.vehicles.get(id);
  }

  getTrailer(id: string): Promise<Trailer | null> {
    return this.trailers.get(id);
  }

  listVehicles(): Promise<Vehicle[]> {
    return this.vehicles.list();
  }
}
