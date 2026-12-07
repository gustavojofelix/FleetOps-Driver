import { Inspection } from '../models/inspection';
import { InspectionItem, InspectionItemDefinition } from '../models/inspection-item';
import { Trip } from '../models/trip';

export type InspectionIssueCode = 'unanswered' | 'failNoteRequired' | 'odometerRequired' | 'odometerInvalid';

export interface InspectionIssue {
  code: InspectionIssueCode;
  itemCode: string | null;
}

export function buildChecklist(template: readonly InspectionItemDefinition[], hasTrailer: boolean): InspectionItem[] {
  return template
    .filter((definition) => hasTrailer || !definition.appliesToTrailer)
    .map((definition) => ({
      code: definition.code,
      category: definition.category,
      safetyCritical: definition.safetyCritical,
      result: null,
      notes: '',
      photos: [],
    }));
}

export function safetyCriticalFailures(items: readonly InspectionItem[]): InspectionItem[] {
  return items.filter((item) => item.safetyCritical && item.result === 'fail');
}

/** Everything that blocks submission. Photos are encouraged for failures but not required (camera may be unavailable). */
export function validateInspection(inspection: Pick<Inspection, 'items' | 'odometerKm'>): InspectionIssue[] {
  const issues: InspectionIssue[] = [];
  for (const item of inspection.items) {
    if (item.result === null) {
      issues.push({ code: 'unanswered', itemCode: item.code });
    } else if (item.result === 'fail' && item.notes.trim().length < 3) {
      issues.push({ code: 'failNoteRequired', itemCode: item.code });
    }
  }
  if (inspection.odometerKm === null) {
    issues.push({ code: 'odometerRequired', itemCode: null });
  } else if (!Number.isInteger(inspection.odometerKm) || inspection.odometerKm < 0 || inspection.odometerKm > 5_000_000) {
    issues.push({ code: 'odometerInvalid', itemCode: null });
  }
  return issues;
}

export interface TripInspectionState {
  latest: Inspection | null;
  passed: boolean;
  unresolvedSafetyFailure: boolean;
}

/** The latest submitted pre-trip inspection decides readiness: a later passing check supersedes an earlier failure. */
export function tripInspectionState(trip: Trip, inspections: readonly Inspection[]): TripInspectionState {
  const latest =
    inspections
      .filter((i) => i.tripId === trip.id && i.vehicleId === trip.vehicleId && i.type === 'preTrip' && i.submittedAt !== null)
      .sort((a, b) => (b.submittedAt ?? '').localeCompare(a.submittedAt ?? ''))[0] ?? null;
  return {
    latest,
    passed: latest !== null && !latest.hasSafetyCriticalFailure,
    unresolvedSafetyFailure: latest?.hasSafetyCriticalFailure ?? false,
  };
}
