import { Incident } from '../../core/models/incident';

export abstract class IncidentRepository {
  /**
   * Brings the copy on this device up to date, if there is a backend and a connection. The reads
   * below never wait for the network.
   */
  async refresh(force = false): Promise<void> {
    void force;
  }
  abstract listMine(): Promise<Incident[]>;
  abstract getById(id: string): Promise<Incident | null>;
  abstract save(incident: Incident, expectedVersion: number | null): Promise<Incident>;
}
