export const CURRENCY_CODES = ['MZN', 'USD', 'ZAR'] as const;
export type CurrencyCode = (typeof CURRENCY_CODES)[number];

/**
 * A monetary amount in its original transaction currency.
 * Amounts are stored in minor units (centavos/cents) to avoid floating-point drift.
 * Money is never converted implicitly; see `ConvertedMoney` for explicit conversions.
 */
export interface Money {
  amountMinor: number;
  currency: CurrencyCode;
}

/** Reserved for a future reporting-currency feature. The original amount is always preserved. */
export interface ConvertedMoney {
  original: Money;
  converted: Money;
  rate: number;
  rateDate: string;
  rateSource: string;
}
