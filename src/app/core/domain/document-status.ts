import { DocumentRecord, DocumentStatus, DocumentType } from '../models/document-record';

/** Document types that normally carry no expiry date. */
const NON_EXPIRING: ReadonlySet<DocumentType> = new Set(['vehicleRegistration', 'cargoManifest', 'waybill', 'customsDeclaration', 'deliveryNote']);

const DAY_MS = 86_400_000;

/**
 * Status from dates only. "valid" means "not expired according to the recorded date";
 * the app cannot verify authenticity.
 */
export function documentStatus(document: DocumentRecord, today: string, warningDays: number): DocumentStatus {
  if (!document.expiresOn) {
    return NON_EXPIRING.has(document.type) ? 'valid' : 'unknown';
  }
  const days = daysUntil(document.expiresOn, today);
  if (days < 0) {
    return 'expired';
  }
  return days <= warningDays ? 'expiringSoon' : 'valid';
}

/** Whole days from `today` to `date` (both `YYYY-MM-DD`). Negative when in the past. */
export function daysUntil(date: string, today: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS);
}
