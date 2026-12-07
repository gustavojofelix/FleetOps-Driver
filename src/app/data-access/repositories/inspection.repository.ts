import { Inspection } from '../../core/models/inspection';

export abstract class InspectionRepository {
  abstract listMine(): Promise<Inspection[]>;
  abstract listForTrip(tripId: string): Promise<Inspection[]>;
  abstract getById(id: string): Promise<Inspection | null>;
  abstract save(inspection: Inspection, expectedVersion: number | null): Promise<Inspection>;
}
