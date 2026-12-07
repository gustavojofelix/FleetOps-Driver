import { IsoDate, IsoDateTime, TenantOwned } from './common';

export const DOCUMENT_TYPES = [
  'drivingLicence',
  'vehicleRegistration',
  'insurance',
  'roadworthiness',
  'crossBorderPermit',
  'cargoManifest',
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
  updatedAt: IsoDateTime;
}
