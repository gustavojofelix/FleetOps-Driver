import { DEFAULT_INSPECTION_TEMPLATE } from '../config/inspection-template';
import { DeliveryLine } from '../models/delivery-line';
import { DocumentRecord } from '../models/document-record';
import { suggestOutcome, validateDelivery } from './delivery-rules';
import { documentStatus } from './document-status';
import { canEditExpense, canMoveExpense, ExpenseInput, validateExpense } from './expense-rules';
import { buildChecklist, safetyCriticalFailures, validateInspection } from './inspection-rules';

const NOW = new Date('2026-10-25T12:00:00+02:00');
const RECEIPT_THRESHOLDS = { MZN: 50_000, USD: 1_000, ZAR: 15_000 };

function expense(overrides: Partial<ExpenseInput> = {}): ExpenseInput {
  return {
    category: 'tolls',
    amount: 250,
    currency: 'MZN',
    transactionDate: '2026-10-25T08:00:00.000Z',
    supplier: 'Portagem de Dondo',
    description: '',
    odometerKm: null,
    litres: null,
    pricePerLitre: null,
    hasReceipt: false,
    ...overrides,
  };
}

describe('expense validation', () => {
  it('accepts a complete toll expense', () => {
    expect(validateExpense(expense(), NOW, RECEIPT_THRESHOLDS)).toMatchObject({ valid: true, errors: {} });
  });

  it('rejects missing, zero, negative and over-precise amounts', () => {
    expect(validateExpense(expense({ amount: null }), NOW, RECEIPT_THRESHOLDS).errors.amount).toBe('required');
    expect(validateExpense(expense({ amount: 0 }), NOW, RECEIPT_THRESHOLDS).errors.amount).toBe('positive');
    expect(validateExpense(expense({ amount: -5 }), NOW, RECEIPT_THRESHOLDS).errors.amount).toBe('positive');
    expect(validateExpense(expense({ amount: 10.123 }), NOW, RECEIPT_THRESHOLDS).errors.amount).toBe('twoDecimals');
  });

  it('rejects future dates and missing supplier', () => {
    const result = validateExpense(expense({ transactionDate: '2026-10-26T08:00:00.000Z', supplier: ' ' }), NOW, RECEIPT_THRESHOLDS);
    expect(result.errors).toMatchObject({ transactionDate: 'future', supplier: 'required' });
  });

  it('requires litres, price and odometer for fuel and warns on inconsistent totals', () => {
    const missing = validateExpense(expense({ category: 'fuel', amount: 1000 }), NOW, RECEIPT_THRESHOLDS);
    expect(missing.errors).toMatchObject({ litres: 'required', pricePerLitre: 'required', odometerKm: 'required' });

    const mismatch = validateExpense(expense({ category: 'fuel', amount: 1000, litres: 20, pricePerLitre: 88, odometerKm: 1000 }), NOW, RECEIPT_THRESHOLDS);
    expect(mismatch.valid).toBe(true);
    expect(mismatch.warnings).toContain('fuelTotalMismatch');
  });

  it('warns when a receipt is expected but not attached', () => {
    expect(validateExpense(expense({ amount: 600 }), NOW, RECEIPT_THRESHOLDS).warnings).toContain('receiptMissing');
    expect(validateExpense(expense({ amount: 600, hasReceipt: true }), NOW, RECEIPT_THRESHOLDS).warnings).not.toContain('receiptMissing');
  });

  it('follows draft → submitted → under review → approved/rejected, never driver approval from draft', () => {
    expect(canMoveExpense('draft', 'submitted')).toBe(true);
    expect(canMoveExpense('draft', 'approved')).toBe(false);
    expect(canMoveExpense('submitted', 'approved')).toBe(false);
    expect(canMoveExpense('underReview', 'approved')).toBe(true);
    expect(canMoveExpense('rejected', 'submitted')).toBe(true);
    expect(canEditExpense('approved')).toBe(false);
    expect(canEditExpense('rejected')).toBe(true);
  });
});

describe('inspection safety rules', () => {
  it('omits trailer-only items when there is no trailer', () => {
    const withTrailer = buildChecklist(DEFAULT_INSPECTION_TEMPLATE, true);
    const withoutTrailer = buildChecklist(DEFAULT_INSPECTION_TEMPLATE, false);
    expect(withTrailer.length).toBeGreaterThan(withoutTrailer.length);
    expect(withoutTrailer.some((item) => item.code === 'coupling')).toBe(false);
  });

  it('requires every item to be answered, notes for failures and a valid odometer', () => {
    const items = buildChecklist(DEFAULT_INSPECTION_TEMPLATE, false);
    const issues = validateInspection({ items, odometerKm: null });
    expect(issues.filter((issue) => issue.code === 'unanswered')).toHaveLength(items.length);
    expect(issues.some((issue) => issue.code === 'odometerRequired')).toBe(true);

    const answered = items.map((item) => ({ ...item, result: item.code === 'brakes' ? ('fail' as const) : ('pass' as const) }));
    expect(validateInspection({ items: answered, odometerKm: 1200.5 }).map((i) => i.code)).toEqual(['failNoteRequired', 'odometerInvalid']);
  });

  it('identifies safety-critical failures only', () => {
    const items = buildChecklist(DEFAULT_INSPECTION_TEMPLATE, true).map((item) => ({
      ...item,
      result: item.code === 'brakes' || item.code === 'mirrors' ? ('fail' as const) : ('pass' as const),
    }));
    expect(safetyCriticalFailures(items).map((item) => item.code)).toEqual(['brakes']);
  });
});

describe('delivery prerequisites', () => {
  const line = (delivered: number, damaged = 0, remarks = ''): DeliveryLine => ({
    cargoLineId: 'l1',
    description: 'Bags',
    unit: 'bag',
    expectedQuantity: 100,
    deliveredQuantity: delivered,
    damagedQuantity: damaged,
    remarks,
  });
  const input = (overrides: Partial<Parameters<typeof validateDelivery>[0]> = {}) => ({
    outcome: 'full' as const,
    receiverName: 'J. Sitoe',
    notes: '',
    lines: [line(100)],
    failureReason: null,
    hasSignature: true,
    ...overrides,
  });

  it('accepts a full, signed delivery', () => {
    expect(validateDelivery(input(), true)).toEqual([]);
  });

  it('never accepts an empty signature as evidence', () => {
    expect(validateDelivery(input({ hasSignature: false }), true).map((i) => i.code)).toContain('signatureRequired');
  });

  it('requires a partial delivery to show and explain a shortfall', () => {
    expect(validateDelivery(input({ outcome: 'partial' }), true).map((i) => i.code)).toContain('partialHasNoShortfall');
    expect(validateDelivery(input({ outcome: 'partial', lines: [line(90, 5)] }), true).map((i) => i.code)).toContain('shortfallExplanationRequired');
    expect(validateDelivery(input({ outcome: 'partial', lines: [line(90, 5, 'Torn bags')] }), true)).toEqual([]);
  });

  it('rejects impossible quantities and full deliveries with shortfall', () => {
    expect(validateDelivery(input({ lines: [line(100, 5)] }), true).map((i) => i.code)).toEqual(['quantityInvalid', 'fullHasShortfall']);
  });

  it('asks what is missing in words when the trip has no quantities', () => {
    const codes = (notes: string) => validateDelivery(input({ outcome: 'partial', lines: [], notes }), true).map((i) => i.code);
    expect(codes('')).toEqual(['partialNotesRequired']);
    expect(codes('Faltam 3 sacos')).toEqual([]);
    expect(validateDelivery(input({ lines: [] }), true)).toEqual([]);
  });

  it('requires reason and notes for a failed delivery but no signature', () => {
    const failed = validateDelivery(input({ outcome: 'failed', hasSignature: false, receiverName: '' }), true).map((i) => i.code);
    expect(failed).toEqual(['failureReasonRequired', 'failureNotesRequired']);
  });

  it('suggests the outcome from quantities', () => {
    expect(suggestOutcome([line(100)])).toBe('full');
    expect(suggestOutcome([line(60)])).toBe('partial');
    expect(suggestOutcome([line(0)])).toBe('failed');
  });
});

describe('document status', () => {
  const doc = (expiresOn: string | null, type: DocumentRecord['type'] = 'insurance'): DocumentRecord => ({
    id: 'd',
    organizationId: 'o',
    type,
    ownerType: 'vehicle',
    ownerId: 'v',
    reference: 'R',
    issuer: null,
    issuedOn: null,
    expiresOn,
    updatedAt: '',
  });

  it('derives status from dates only', () => {
    expect(documentStatus(doc('2026-10-20'), '2026-10-25', 30)).toBe('expired');
    expect(documentStatus(doc('2026-11-10'), '2026-10-25', 30)).toBe('expiringSoon');
    expect(documentStatus(doc('2027-06-01'), '2026-10-25', 30)).toBe('valid');
    expect(documentStatus(doc(null), '2026-10-25', 30)).toBe('unknown');
    expect(documentStatus(doc(null, 'vehicleRegistration'), '2026-10-25', 30)).toBe('valid');
  });
});
