import { Expense } from '../../core/models/expense';

export interface ConsumptionEstimate {
  vehicleId: string;
  litresPer100Km: number;
  distanceKm: number;
  litres: number;
  fillCount: number;
}

/** Minimum distance between first and last fill before an estimate is shown. */
const MIN_DISTANCE_KM = 300;
const MIN_FILLS = 3;

/**
 * Rough per-vehicle estimate: litres added after the first fill, divided by the distance
 * between the first and last fill. Only meaningful if fills are to a full tank — the
 * app cannot know that, so the result is always presented as an estimate.
 * Returns `null` when records are insufficient (missing odometers, too few fills, short distance).
 */
export function estimateConsumption(expenses: readonly Expense[], vehicleId: string): ConsumptionEstimate | null {
  const fills = expenses
    .filter((e) => e.vehicleId === vehicleId && e.fuel && e.odometerKm !== null && e.status !== 'rejected')
    .sort((a, b) => a.odometerKm! - b.odometerKm!);
  if (fills.length < MIN_FILLS) {
    return null;
  }
  const distanceKm = fills[fills.length - 1].odometerKm! - fills[0].odometerKm!;
  if (distanceKm < MIN_DISTANCE_KM) {
    return null;
  }
  const litres = fills.slice(1).reduce((sum, e) => sum + e.fuel!.litres, 0);
  return { vehicleId, litresPer100Km: (litres / distanceKm) * 100, distanceKm, litres, fillCount: fills.length };
}
