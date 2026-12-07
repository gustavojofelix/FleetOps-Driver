import { DeliveryConfirmation } from '../models/delivery-confirmation';
import { DocumentRecord } from '../models/document-record';
import { Driver } from '../models/driver';
import { Expense } from '../models/expense';
import { TripPositionRecord } from '../models/gps-position';
import { Incident } from '../models/incident';
import { Inspection } from '../models/inspection';
import { AppNotification } from '../models/notification';
import { Organization } from '../models/organization';
import { SyncOperation } from '../models/sync-operation';
import { Trailer } from '../models/trailer';
import { Trip } from '../models/trip';
import { TripEvent } from '../models/trip-event';
import { Vehicle } from '../models/vehicle';

/** Binary attachment stored in IndexedDB (web). Native builds use the filesystem instead. */
export interface AttachmentBlobRecord {
  id: string;
  blob: Blob;
  mimeType: string;
}

export interface MetaRecord {
  id: string;
  value: string | number | boolean | null;
}

/** Operations "received" by the local mock server, used for idempotency checks. */
export interface MockServerReceipt {
  id: string;
  entityType: string;
  entityId: string;
  receivedAt: string;
}

/** Every IndexedDB object store and the record type it holds. All stores use `id` as key path. */
export interface StoreRecordMap {
  organizations: Organization;
  drivers: Driver;
  vehicles: Vehicle;
  trailers: Trailer;
  trips: Trip;
  tripEvents: TripEvent;
  inspections: Inspection;
  expenses: Expense;
  deliveries: DeliveryConfirmation;
  incidents: Incident;
  documents: DocumentRecord;
  notifications: AppNotification;
  positions: TripPositionRecord;
  syncQueue: SyncOperation;
  attachments: AttachmentBlobRecord;
  meta: MetaRecord;
  mockServer: MockServerReceipt;
}

export type StoreName = keyof StoreRecordMap;

export const STORE_NAMES: readonly StoreName[] = [
  'organizations',
  'drivers',
  'vehicles',
  'trailers',
  'trips',
  'tripEvents',
  'inspections',
  'expenses',
  'deliveries',
  'incidents',
  'documents',
  'notifications',
  'positions',
  'syncQueue',
  'attachments',
  'meta',
  'mockServer',
];

/** Stores that hold seeded fixture data or local operational data (cleared on demo reset). */
export const OPERATIONAL_STORES: readonly StoreName[] = STORE_NAMES;
