import { CURRENCY_CODES, CurrencyCode } from '../models/money';
import { Expense, ExpenseCategory, ExpenseStatus } from '../models/expense';

/** Raw values from the expense form (major units, as typed by the driver). */
export interface ExpenseInput {
  category: ExpenseCategory | null;
  amount: number | null;
  currency: CurrencyCode | null;
  transactionDate: string | null;
  supplier: string;
  description: string;
  odometerKm: number | null;
  litres: number | null;
  pricePerLitre: number | null;
  hasReceipt: boolean;
}

export type ExpenseField = 'category' | 'amount' | 'currency' | 'transactionDate' | 'supplier' | 'odometerKm' | 'litres' | 'pricePerLitre';

export type ExpenseErrorCode =
  | 'required'
  | 'positive'
  | 'tooLarge'
  | 'twoDecimals'
  | 'future'
  | 'integer'
  | 'unsupportedCurrency';

export type ExpenseWarningCode = 'fuelTotalMismatch' | 'receiptMissing';

export interface ExpenseValidation {
  errors: Partial<Record<ExpenseField, ExpenseErrorCode>>;
  warnings: ExpenseWarningCode[];
  valid: boolean;
}

const MAX_AMOUNT = 10_000_000;
const MAX_LITRES = 2_000;
/** Tolerance between litres × price and the total (rounding at the pump). */
const FUEL_TOTAL_TOLERANCE = 0.02;

export function validateExpense(input: ExpenseInput, now: Date, receiptThresholdMinor: Record<string, number>): ExpenseValidation {
  const errors: ExpenseValidation['errors'] = {};
  const warnings: ExpenseWarningCode[] = [];

  if (!input.category) {
    errors.category = 'required';
  }
  if (!input.currency) {
    errors.currency = 'required';
  } else if (!(CURRENCY_CODES as readonly string[]).includes(input.currency)) {
    errors.currency = 'unsupportedCurrency';
  }
  const amountError = positiveAmount(input.amount, MAX_AMOUNT, true);
  if (amountError) {
    errors.amount = amountError;
  }
  if (!input.transactionDate) {
    errors.transactionDate = 'required';
  } else if (Date.parse(input.transactionDate) > now.getTime() + 5 * 60_000) {
    errors.transactionDate = 'future';
  }
  if (input.supplier.trim().length < 2) {
    errors.supplier = 'required';
  }
  if (input.odometerKm !== null && (!Number.isInteger(input.odometerKm) || input.odometerKm < 0)) {
    errors.odometerKm = 'integer';
  }

  if (input.category === 'fuel') {
    const litresError = positiveAmount(input.litres, MAX_LITRES, false);
    if (litresError) {
      errors.litres = litresError;
    }
    const priceError = positiveAmount(input.pricePerLitre, 100_000, false);
    if (priceError) {
      errors.pricePerLitre = priceError;
    }
    if (input.odometerKm === null) {
      errors.odometerKm = 'required';
    }
    if (!litresError && !priceError && input.amount && input.litres && input.pricePerLitre) {
      const expected = input.litres * input.pricePerLitre;
      if (Math.abs(expected - input.amount) / input.amount > FUEL_TOTAL_TOLERANCE) {
        warnings.push('fuelTotalMismatch');
      }
    }
  }

  if (!input.hasReceipt && input.amount && input.currency) {
    const threshold = receiptThresholdMinor[input.currency];
    if (threshold !== undefined && Math.round(input.amount * 100) > threshold) {
      warnings.push('receiptMissing');
    }
  }

  return { errors, warnings, valid: Object.keys(errors).length === 0 };
}

function positiveAmount(value: number | null, max: number, twoDecimals: boolean): ExpenseErrorCode | null {
  if (value === null || Number.isNaN(value)) {
    return 'required';
  }
  if (value <= 0) {
    return 'positive';
  }
  if (value > max) {
    return 'tooLarge';
  }
  if (twoDecimals && Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) {
    return 'twoDecimals';
  }
  return null;
}

/** Drivers can edit and (re)submit drafts and rejected expenses. Approval is never a driver action. */
export function canEditExpense(status: ExpenseStatus): boolean {
  return status === 'draft' || status === 'rejected';
}

export const EXPENSE_STATUS_FLOW: Readonly<Record<ExpenseStatus, readonly ExpenseStatus[]>> = {
  draft: ['submitted'],
  submitted: ['underReview'],
  underReview: ['approved', 'rejected'],
  approved: [],
  rejected: ['submitted'],
  recorded: [],
};

export function canMoveExpense(from: ExpenseStatus, to: ExpenseStatus): boolean {
  return EXPENSE_STATUS_FLOW[from].includes(to);
}

export function isFuel(expense: Pick<Expense, 'category'>): boolean {
  return expense.category === 'fuel';
}
