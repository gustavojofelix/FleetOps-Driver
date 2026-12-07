import { inject, Injectable, signal } from '@angular/core';
import { IncidentRepository } from '../../data-access/repositories/incident.repository';
import { TripRepository } from '../../data-access/repositories/trip.repository';
import { InspectionRepository } from '../../data-access/repositories/inspection.repository';
import { VehicleRepository } from '../../data-access/repositories/vehicle.repository';
import { APP_CONFIG } from '../config/app-config';
import { DocumentService } from '../domain/document.service';
import { tripInspectionState } from '../domain/inspection-rules';
import { AiInsight } from '../models/ai-insight';
import { Expense } from '../models/expense';
import { Trip } from '../models/trip';
import { KeyValueStore } from '../storage/key-value-store';
import { AiProvider, IncidentDraft, IncidentDraftInput } from './ai-provider';
import { AnomalyHint, detectExpenseAnomalies } from './expense-anomaly-rules';

const AI_ENABLED_KEY = 'assistiveFeatures';

/**
 * Facade for optional assistive features. Core workflows never depend on it; when the
 * driver turns assistance off, the related cards simply disappear.
 */
@Injectable({ providedIn: 'root' })
export class AiAssistantService {
  private readonly provider = inject(AiProvider);
  private readonly trips = inject(TripRepository);
  private readonly inspections = inject(InspectionRepository);
  private readonly incidents = inject(IncidentRepository);
  private readonly vehicles = inject(VehicleRepository);
  private readonly documents = inject(DocumentService);
  private readonly store = inject(KeyValueStore);
  private readonly config = inject(APP_CONFIG);

  readonly enabled = signal(true);
  readonly providerKind = this.provider.kind;

  async init(): Promise<void> {
    this.enabled.set((await this.store.get<boolean>(AI_ENABLED_KEY)) ?? true);
  }

  async setEnabled(enabled: boolean): Promise<void> {
    this.enabled.set(enabled);
    await this.store.set(AI_ENABLED_KEY, enabled);
  }

  async tripBriefing(trip: Trip): Promise<AiInsight> {
    if (!this.documents.loaded()) {
      await this.documents.load();
    }
    const [vehicle, trailer, inspections, events, incidents] = await Promise.all([
      this.vehicles.getVehicle(trip.vehicleId),
      trip.trailerId ? this.vehicles.getTrailer(trip.trailerId) : Promise.resolve(null),
      this.inspections.listForTrip(trip.id),
      this.trips.listEvents(trip.id),
      this.incidents.listMine(),
    ]);
    return this.provider.generateTripBriefing({
      trip,
      vehicle,
      trailer,
      documents: this.documents.checkForTrip(trip),
      inspection: tripInspectionState(trip, inspections),
      events,
      incidents: incidents.filter((incident) => incident.tripId === trip.id),
    });
  }

  draftIncident(input: IncidentDraftInput): Promise<IncidentDraft> {
    return this.provider.draftIncidentReport(input);
  }

  /** Rule-based expense checks (no model involved). */
  async expenseHints(expenses: readonly Expense[], trips: readonly Trip[]): Promise<AnomalyHint[]> {
    const vehicles = await this.vehicles.listVehicles();
    return detectExpenseAnomalies(expenses, trips, vehicles, this.config.anomalies);
  }
}
