import { EnvironmentProviders, makeEnvironmentProviders } from '@angular/core';
import { AiProvider } from '../core/ai/ai-provider';
import { MockAiProvider } from '../core/ai/mock-ai-provider';
import { CapacitorLocationService } from '../core/gps/capacitor-location.service';
import { LocationService } from '../core/gps/location-service';
import { CapacitorPushPlatform, PushPlatform } from '../core/services/push-platform';
import { AttachmentStore, DeviceAttachmentStore, RemoteFiles } from '../core/storage/attachment-store';
import { KeyValueStore, PreferencesKeyValueStore } from '../core/storage/key-value-store';
import { SyncTransport } from '../core/sync/sync-transport';
import { MockSyncTransport } from './adapters/mock-sync-transport';
import { MockAuthRepository } from './mock/mock-auth.repository';
import { MockDeliveryRepository } from './mock/mock-delivery.repository';
import { MockDocumentRepository } from './mock/mock-document.repository';
import { MockDriverRepository } from './mock/mock-driver.repository';
import { MockExpenseRepository } from './mock/mock-expense.repository';
import { MockIncidentRepository } from './mock/mock-incident.repository';
import { MockInspectionRepository } from './mock/mock-inspection.repository';
import { MockNotificationRepository } from './mock/mock-notification.repository';
import { MockPushDeviceRepository } from './mock/mock-push-device.repository';
import { MockTripRepository } from './mock/mock-trip.repository';
import { MockVehicleRepository } from './mock/mock-vehicle.repository';
import { AuthRepository } from './repositories/auth.repository';
import { DeliveryRepository } from './repositories/delivery.repository';
import { DocumentRepository } from './repositories/document.repository';
import { DriverRepository } from './repositories/driver.repository';
import { ExpenseRepository } from './repositories/expense.repository';
import { IncidentRepository } from './repositories/incident.repository';
import { InspectionRepository } from './repositories/inspection.repository';
import { NotificationRepository } from './repositories/notification.repository';
import { PushDeviceRepository } from './repositories/push-device.repository';
import { TripRepository } from './repositories/trip.repository';
import { VehicleRepository } from './repositories/vehicle.repository';
import { DriverBackend } from './supabase/driver-backend';
import { SupabaseDriverBackend } from './supabase/supabase-driver-backend';
import {
  SupabaseAuthRepository,
  SupabaseDocumentRepository,
  SupabaseDriverRepository,
  SupabaseExpenseRepository,
  SupabaseIncidentRepository,
  SupabaseNotificationRepository,
  SupabasePushDeviceRepository,
  SupabaseTripRepository,
  SupabaseVehicleRepository,
} from './supabase/supabase-repositories';
import { SupabaseSyncTransport } from './supabase/supabase-sync-transport';

/**
 * Local demo data layer: JSON fixtures + IndexedDB + simulated sync.
 * Screens and domain services only depend on the abstract classes bound here, so the same
 * screens run on `provideSupabaseDataAccess()` (see docs/supabase-migration.md).
 */
export function provideMockDataAccess(): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: AuthRepository, useClass: MockAuthRepository },
    { provide: DriverRepository, useClass: MockDriverRepository },
    { provide: VehicleRepository, useClass: MockVehicleRepository },
    { provide: TripRepository, useClass: MockTripRepository },
    { provide: ExpenseRepository, useClass: MockExpenseRepository },
    { provide: InspectionRepository, useClass: MockInspectionRepository },
    { provide: DeliveryRepository, useClass: MockDeliveryRepository },
    { provide: IncidentRepository, useClass: MockIncidentRepository },
    { provide: DocumentRepository, useClass: MockDocumentRepository },
    { provide: NotificationRepository, useClass: MockNotificationRepository },
    { provide: PushDeviceRepository, useClass: MockPushDeviceRepository },
    { provide: SyncTransport, useClass: MockSyncTransport },
    { provide: AiProvider, useClass: MockAiProvider },
  ]);
}

/**
 * The FleetOps MZ backend: sign-in with phone number and PIN, the driver's own profile and trips,
 * the steps the driver records on them, proof of delivery, inspections, incidents, expenses and
 * fuel with their receipts, the documents that concern the driver and what the office has to tell.
 * Deliveries, inspections and incidents are read together with the trips.
 */
export function provideSupabaseDataAccess(): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: DriverBackend, useClass: SupabaseDriverBackend },
    { provide: RemoteFiles, useExisting: DriverBackend },
    { provide: AuthRepository, useClass: SupabaseAuthRepository },
    { provide: DriverRepository, useClass: SupabaseDriverRepository },
    { provide: VehicleRepository, useClass: SupabaseVehicleRepository },
    { provide: TripRepository, useClass: SupabaseTripRepository },
    { provide: ExpenseRepository, useClass: SupabaseExpenseRepository },
    { provide: InspectionRepository, useClass: MockInspectionRepository },
    { provide: DeliveryRepository, useClass: MockDeliveryRepository },
    { provide: IncidentRepository, useClass: SupabaseIncidentRepository },
    { provide: DocumentRepository, useClass: SupabaseDocumentRepository },
    { provide: NotificationRepository, useClass: SupabaseNotificationRepository },
    { provide: PushDeviceRepository, useClass: SupabasePushDeviceRepository },
    { provide: SyncTransport, useClass: SupabaseSyncTransport },
    { provide: AiProvider, useClass: MockAiProvider },
  ]);
}

/** Device capabilities (storage, files, location, push messages). Shared by every data-access mode. */
export function providePlatformServices(): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: KeyValueStore, useClass: PreferencesKeyValueStore },
    { provide: AttachmentStore, useClass: DeviceAttachmentStore },
    { provide: LocationService, useClass: CapacitorLocationService },
    { provide: PushPlatform, useClass: CapacitorPushPlatform },
  ]);
}
