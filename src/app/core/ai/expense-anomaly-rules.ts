import { AnomalyThresholds } from '../config/app-config';
import { InsightTone } from '../models/ai-insight';
import { Expense, ExpenseCategory } from '../models/expense';
import { Trip } from '../models/trip';
import { Vehicle } from '../models/vehicle';

export type AnomalyCode = 'fuelOverTank' | 'fuelPriceHigh' | 'missingOdometer' | 'possibleDuplicate' | 'missingReceipt' | 'budgetOverrun';

/** A potential anomaly found by a fixed rule. Not a confirmed error and not an accusation. */
export interface AnomalyHint {
  code: AnomalyCode;
  expenseId: string | null;
  tripId: string | null;
  params: Record<string, string | number>;
  tone: InsightTone;
}

const BUDGET_CATEGORY: Partial<Record<ExpenseCategory, keyof Trip['budget']>> = {
  fuel: 'fuel',
  tolls: 'tolls',
  allowance: 'allowances',
};

/** Minimum comparable fuel records before a price comparison is attempted; the hint states the sample size. */
const MIN_PRICE_SAMPLES = 2;

export function detectExpenseAnomalies(
  expenses: readonly Expense[],
  trips: readonly Trip[],
  vehicles: readonly Vehicle[],
  thresholds: AnomalyThresholds,
): AnomalyHint[] {
  const hints: AnomalyHint[] = [];
  const vehiclesById = new Map(vehicles.map((vehicle) => [vehicle.id, vehicle]));

  for (const expense of expenses) {
    const base = { expenseId: expense.id, tripId: expense.tripId };

    if (expense.fuel) {
      const tank = vehiclesById.get(expense.vehicleId)?.fuelTankLitres;
      if (tank && expense.fuel.litres > tank * thresholds.fuelTankShare) {
        hints.push({ ...base, code: 'fuelOverTank', params: { litres: expense.fuel.litres, tank }, tone: 'warning' });
      }
      if (expense.odometerKm === null) {
        hints.push({ ...base, code: 'missingOdometer', params: {}, tone: 'info' });
      }
      const comparable = expenses
        .filter((other) => other.fuel && other.id !== expense.id && other.amount.currency === expense.amount.currency)
        .map((other) => other.fuel!.pricePerLitre.amountMinor);
      if (comparable.length >= MIN_PRICE_SAMPLES) {
        const reference = median(comparable);
        const deviation = (expense.fuel.pricePerLitre.amountMinor - reference) / reference;
        if (deviation > thresholds.fuelPriceDeviation) {
          hints.push({ ...base, code: 'fuelPriceHigh', params: { percent: Math.round(deviation * 100), samples: comparable.length }, tone: 'warning' });
        }
      }
    }

    const threshold = thresholds.receiptRequiredAboveMinor[expense.amount.currency];
    if (!expense.receipt && threshold !== undefined && expense.amount.amountMinor > threshold) {
      hints.push({ ...base, code: 'missingReceipt', params: {}, tone: 'info' });
    }

    const windowMs = thresholds.duplicateWindowHours * 3_600_000;
    const twin = expenses.find(
      (other) =>
        other.id < expense.id &&
        other.category === expense.category &&
        other.amount.currency === expense.amount.currency &&
        other.amount.amountMinor === expense.amount.amountMinor &&
        (other.tripId === expense.tripId || other.supplier === expense.supplier) &&
        Math.abs(Date.parse(other.transactionDate) - Date.parse(expense.transactionDate)) <= windowMs,
    );
    if (twin) {
      hints.push({ ...base, code: 'possibleDuplicate', params: { supplier: twin.supplier }, tone: 'warning' });
    }
  }

  for (const trip of trips) {
    for (const [category, budgetKey] of Object.entries(BUDGET_CATEGORY) as [ExpenseCategory, keyof Trip['budget']][]) {
      const budget = trip.budget[budgetKey];
      if (!budget) {
        continue;
      }
      // Only same-currency spend is compared; other currencies are never converted.
      const spent = expenses
        .filter((e) => e.tripId === trip.id && e.category === category && e.amount.currency === budget.currency && e.status !== 'rejected')
        .reduce((sum, e) => sum + e.amount.amountMinor, 0);
      if (spent > budget.amountMinor * (1 + thresholds.budgetOverrunShare)) {
        hints.push({
          code: 'budgetOverrun',
          expenseId: null,
          tripId: trip.id,
          params: { reference: trip.reference, category, percent: Math.round((spent / budget.amountMinor - 1) * 100) },
          tone: 'warning',
        });
      }
    }
  }
  return hints;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
