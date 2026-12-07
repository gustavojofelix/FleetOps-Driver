import { TripDocumentCheck } from '../domain/document.service';
import { TripInspectionState } from '../domain/inspection-rules';
import { AiInsight, AiProviderKind, InsightItem } from '../models/ai-insight';
import { Incident, IncidentSeverity, IncidentType } from '../models/incident';
import { Trailer } from '../models/trailer';
import { Trip } from '../models/trip';
import { TripEvent } from '../models/trip-event';
import { Vehicle } from '../models/vehicle';

/** Everything the briefing may use. Providers must not add facts that are not in here. */
export interface TripBriefingContext {
  trip: Trip;
  vehicle: Vehicle | null;
  trailer: Trailer | null;
  documents: TripDocumentCheck[];
  inspection: TripInspectionState;
  events: TripEvent[];
  incidents: Incident[];
}

export interface IncidentDraftInput {
  text: string;
  tripReference: string | null;
  vehicleRegistration: string | null;
  hasLocation: boolean;
  immediateAction: string;
  photoCount: number;
}

export interface IncidentDraft {
  /** Driver's own words with whitespace, capitalisation and punctuation tidied. Facts unchanged. */
  description: string;
  suggestedType: IncidentType | null;
  suggestedSeverity: IncidentSeverity | null;
  /** Words in the driver's text that led to the suggestions, shown for transparency. */
  matchedTerms: string[];
  /** Questions the report does not yet answer. */
  missingInformation: InsightItem[];
  provider: AiProviderKind;
  disclaimerKey: string;
}

/**
 * Pluggable assistant provider. Feature components depend on `AiAssistantService`, never on
 * a concrete provider. A future remote provider must call an authenticated backend endpoint
 * (e.g. a Supabase Edge Function) — never an AI vendor API with a key shipped in the app.
 */
export abstract class AiProvider {
  abstract readonly kind: AiProviderKind;
  abstract generateTripBriefing(context: TripBriefingContext): Promise<AiInsight>;
  abstract draftIncidentReport(input: IncidentDraftInput): Promise<IncidentDraft>;
}
