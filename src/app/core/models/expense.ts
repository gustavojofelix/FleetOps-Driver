import { Audited, IsoDateTime, TenantOwned } from './common';
import { ExpenseAttachment } from './expense-attachment';
import { Money } from './money';

export const EXPENSE_CATEGORIES = [
  'fuel',
  'tolls',
  'parking',
  'allowance',
  'loading',
  'repairs',
  'accommodation',
  'other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_STATUSES = ['draft', 'submitted', 'underReview', 'approved', 'rejected', 'recorded'] as const;
/** `recorded`: fuel the office has. Unlike other expenses, it is not approved: it counts at once. */
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

export interface FuelDetails {
  litres: number;
  pricePerLitre: Money;
  station: string;
  /** Missing on records of earlier versions. */
  fullTank?: boolean;
}

export interface Expense extends TenantOwned, Audited {
  id: string;
  tripId: string | null;
  driverId: string;
  vehicleId: string;
  category: ExpenseCategory;
  amount: Money;
  transactionDate: IsoDateTime;
  supplier: string;
  description: string;
  odometerKm: number | null;
  fuel: FuelDetails | null;
  receipt: ExpenseAttachment | null;
  status: ExpenseStatus;
  rejectionReason: string | null;
  submittedAt: IsoDateTime | null;
  reviewedAt: IsoDateTime | null;
  /** True when the review decision came from the local demo simulator, not a real reviewer. */
  reviewIsDemo: boolean;
}
