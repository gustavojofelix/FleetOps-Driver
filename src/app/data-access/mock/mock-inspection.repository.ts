import { inject, Injectable } from '@angular/core';
import { SessionStore } from '../../core/auth/session-store';
import { Inspection } from '../../core/models/inspection';
import { LocalDatabase } from '../../core/storage/local-database';
import { InspectionRepository } from '../repositories/inspection.repository';
import { ScopedCollection } from './scoped-collection';

@Injectable()
export class MockInspectionRepository extends InspectionRepository {
  private readonly inspections = new ScopedCollection(
    inject(LocalDatabase),
    inject(SessionStore),
    'inspections',
    (inspection, session) => inspection.driverId === session.driverId,
  );

  async listMine(): Promise<Inspection[]> {
    return (await this.inspections.list()).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  async listForTrip(tripId: string): Promise<Inspection[]> {
    return (await this.listMine()).filter((inspection) => inspection.tripId === tripId);
  }

  getById(id: string): Promise<Inspection | null> {
    return this.inspections.get(id);
  }

  save(inspection: Inspection, expectedVersion: number | null): Promise<Inspection> {
    return this.inspections.saveVersioned(inspection, expectedVersion);
  }
}
