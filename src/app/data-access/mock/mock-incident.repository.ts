import { inject, Injectable } from '@angular/core';
import { SessionStore } from '../../core/auth/session-store';
import { Incident } from '../../core/models/incident';
import { LocalDatabase } from '../../core/storage/local-database';
import { IncidentRepository } from '../repositories/incident.repository';
import { ScopedCollection } from './scoped-collection';

@Injectable()
export class MockIncidentRepository extends IncidentRepository {
  private readonly incidents = new ScopedCollection(
    inject(LocalDatabase),
    inject(SessionStore),
    'incidents',
    (incident, session) => incident.driverId === session.driverId,
  );

  async listMine(): Promise<Incident[]> {
    return (await this.incidents.list()).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  }

  getById(id: string): Promise<Incident | null> {
    return this.incidents.get(id);
  }

  save(incident: Incident, expectedVersion: number | null): Promise<Incident> {
    return this.incidents.saveVersioned(incident, expectedVersion);
  }
}
