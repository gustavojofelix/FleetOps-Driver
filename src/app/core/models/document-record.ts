import { AttachmentRef } from './attachment-ref';
import { IsoDate, IsoDateTime, TenantOwned } from './common';

export const DOCUMENT_TYPES = [
  'drivingLicence',
  'vehicleRegistration',
  'insurance',
  'roadworthiness',
  'roadTax',
  'crossBorderPermit',
  'cargoManifest',
  'waybill',
  'customsDeclaration',
  'deliveryNote',
  'medicalCertificate',
  'other',
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export type DocumentOwnerType = 'driver' | 'vehicle' | 'trailer' | 'trip';

/** Status derived from dates only. The app cannot verify a document's authenticity. */
export type DocumentStatus = 'valid' | 'expiringSoon' | 'expired' | 'unknown';

export interface DocumentRecord extends TenantOwned {
  id: string;
  type: DocumentType;
  ownerType: DocumentOwnerType;
  ownerId: string;
  reference: string;
  issuer: string | null;
  issuedOn: IsoDate | null;
  expiresOn: IsoDate | null;
  /** What the company called it. Without one the kind of document is the title. */
  title?: string | null;
  /** The plate or the trip it belongs to, when the backend says so. */
  ownerLabel?: string | null;
  /** The scanned document the company keeps. */
  file?: AttachmentRef | null;
  /** Its copy on this phone, from the first time the driver opened it. */
  localFile?: AttachmentRef | null;
  updatedAt: IsoDateTime;
}
