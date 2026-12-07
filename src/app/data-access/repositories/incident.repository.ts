import { Incident } from '../../core/models/incident';

export abstract class IncidentRepository {
  abstract listMine(): Promise<Incident[]>;
  abstract getById(id: string): Promise<Incident | null>;
  abstract save(incident: Incident, expectedVersion: number | null): Promise<Incident>;
}
