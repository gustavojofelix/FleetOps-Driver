import { DeliveryFailureReason, DeliveryOutcome } from '../models/delivery-confirmation';
import { DeliveryLine } from '../models/delivery-line';

export interface DeliveryInput {
  outcome: DeliveryOutcome;
  receiverName: string;
  notes: string;
  lines: DeliveryLine[];
  failureReason: DeliveryFailureReason | null;
  hasSignature: boolean;
}

export type DeliveryIssueCode =
  | 'receiverRequired'
  | 'signatureRequired'
  | 'quantityInvalid'
  | 'fullHasShortfall'
  | 'partialHasNoShortfall'
  | 'partialNotesRequired'
  | 'shortfallExplanationRequired'
  | 'failureReasonRequired'
  | 'failureNotesRequired';

export interface DeliveryIssue {
  code: DeliveryIssueCode;
  lineId: string | null;
}

export function shortfall(line: DeliveryLine): number {
  return Math.max(0, line.expectedQuantity - line.deliveredQuantity);
}

/** Outcome implied by the quantities — used to pre-select full/partial. */
export function suggestOutcome(lines: readonly DeliveryLine[]): DeliveryOutcome {
  if (lines.every((line) => line.deliveredQuantity === 0)) {
    return 'failed';
  }
  return lines.some((line) => shortfall(line) > 0 || line.damagedQuantity > 0) ? 'partial' : 'full';
}

export function validateDelivery(input: DeliveryInput, requireSignature: boolean): DeliveryIssue[] {
  const issues: DeliveryIssue[] = [];

  for (const line of input.lines) {
    const valid =
      Number.isInteger(line.deliveredQuantity) &&
      Number.isInteger(line.damagedQuantity) &&
      line.deliveredQuantity >= 0 &&
      line.damagedQuantity >= 0 &&
      line.deliveredQuantity + line.damagedQuantity <= line.expectedQuantity;
    if (!valid) {
      issues.push({ code: 'quantityInvalid', lineId: line.cargoLineId });
    }
  }

  if (input.outcome === 'failed') {
    if (!input.failureReason) {
      issues.push({ code: 'failureReasonRequired', lineId: null });
    }
    if (input.notes.trim().length < 5) {
      issues.push({ code: 'failureNotesRequired', lineId: null });
    }
    return issues;
  }

  if (input.receiverName.trim().length < 2) {
    issues.push({ code: 'receiverRequired', lineId: null });
  }
  if (requireSignature && !input.hasSignature) {
    issues.push({ code: 'signatureRequired', lineId: null });
  }

  const linesWithGap = input.lines.filter((line) => shortfall(line) > 0 || line.damagedQuantity > 0);
  if (input.outcome === 'full' && linesWithGap.length > 0) {
    issues.push({ code: 'fullHasShortfall', lineId: null });
  }
  if (input.outcome === 'partial' && input.lines.length === 0) {
    // The trip does not say how much of what it carries: the driver's words have to.
    if (input.notes.trim().length < 5) {
      issues.push({ code: 'partialNotesRequired', lineId: null });
    }
  } else if (input.outcome === 'partial') {
    if (linesWithGap.length === 0) {
      issues.push({ code: 'partialHasNoShortfall', lineId: null });
    }
    for (const line of linesWithGap) {
      if (line.remarks.trim().length < 3 && input.notes.trim().length < 5) {
        issues.push({ code: 'shortfallExplanationRequired', lineId: line.cargoLineId });
      }
    }
  }
  return issues;
}
