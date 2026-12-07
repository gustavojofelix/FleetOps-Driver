import { CurrencyCode, Money } from '../../core/models/money';

/** Converts a major-unit decimal (e.g. 1250.5) to integer minor units (125050). */
export function toMinorUnits(major: number): number {
  return Math.round(major * 100);
}

export function toMajorUnits(minor: number): number {
  return minor / 100;
}

export function money(major: number, currency: CurrencyCode): Money {
  return { amountMinor: toMinorUnits(major), currency };
}

/** Sums amounts grouped by currency. Different currencies are never added together. */
export function sumByCurrency(amounts: readonly Money[]): Money[] {
  const totals = new Map<CurrencyCode, number>();
  for (const amount of amounts) {
    totals.set(amount.currency, (totals.get(amount.currency) ?? 0) + amount.amountMinor);
  }
  return [...totals.entries()].map(([currency, amountMinor]) => ({ currency, amountMinor }));
}
