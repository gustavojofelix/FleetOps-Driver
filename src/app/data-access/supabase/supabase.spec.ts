import { Injectable } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { APP_CONFIG, BACKEND_FEATURES } from '../../core/config/app-config';
import { DocumentService } from '../../core/domain/document.service';
import { DeliveryService, DeliverySubmission } from '../../core/domain/delivery.service';
import { ExpenseDraftInput, ExpenseService } from '../../core/domain/expense.service';
import { IncidentInput, IncidentService } from '../../core/domain/incident.service';
import { InspectionService } from '../../core/domain/inspection.service';
import { TripAction } from '../../core/domain/trip-state-machine';
import { TripActionInput, TripWorkflowService } from '../../core/domain/trip-workflow.service';
import { SyncEngine } from '../../core/sync/sync-engine.service';
import { SyncQueueService } from '../../core/sync/sync-queue.service';
import { SessionService } from '../../core/auth/session.service';
import { SessionStore } from '../../core/auth/session-store';
import { TripLocationService } from '../../core/gps/trip-location.service';
import { GpsPosition } from '../../core/models/gps-position';
import { AppSessionService } from '../../core/services/app-session.service';
import { ConnectivityService } from '../../core/services/connectivity.service';
import { DriverContextService } from '../../core/services/driver-context.service';
import { FileOpener } from '../../core/services/file-opener.service';
import { NotificationCenter } from '../../core/services/notification-center.service';
import { PushPlatform } from '../../core/services/push-platform';
import { PushService } from '../../core/services/push.service';
import { TranslationService } from '../../core/i18n/translation.service';
import { ToastService } from '../../core/services/toast.service';
import { TripStore } from '../../core/services/trip-store.service';
import { AttachmentStore } from '../../core/storage/attachment-store';
import { KeyValueStore } from '../../core/storage/key-value-store';
import { LocalDatabase } from '../../core/storage/local-database';
import { DocumentListPage } from '../../features/documents/document-list-page/document-list-page';
import { NotificationListPage } from '../../features/notifications/notification-list-page/notification-list-page';
import { DeliveryPage } from '../../features/delivery/delivery-page/delivery-page';
import { ExpenseDetailPage } from '../../features/expenses/expense-detail-page/expense-detail-page';
import { FakePushPlatform, gpsFix, MemoryAttachmentStore } from '../../../testing/fakes';
import { fakeLocation, fixedClock, provideTestEnvironment, useTranslations } from '../../../testing/test-providers';
import { IncidentDetailPage } from '../../features/incidents/incident-detail-page/incident-detail-page';
import { SyncCenterPage } from '../../features/sync/sync-center-page/sync-center-page';
import { TripDetailsPage } from '../../features/trips/trip-details-page/trip-details-page';
import { provideSupabaseDataAccess } from '../providers';
import { InspectionRepository } from '../repositories/inspection.repository';
import {
  BackendError,
  DriverBackend,
  RemoteDelivery,
  RemoteDeliverySubmission,
  RemoteDocument,
  RemoteExpense,
  RemoteExpenseAnswer,
  RemoteExpenseSubmission,
  RemoteIncident,
  RemoteIncidentSubmission,
  RemoteInspection,
  RemoteInspectionSubmission,
  RemoteNotification,
  RemoteOperation,
  RemoteOperationAnswer,
  RemotePosition,
  RemoteProfile,
  RemoteRecordAnswer,
  RemoteReportKind,
  RemoteTrip,
  RemoteVehicle,
} from './driver-backend';
import { isValidPin, loginAlias, loginPhone } from './login-alias';
import { mapDocument, mapExpense, mapNotification, mapTrip, mapTripStatus } from './remote-mapping';
import { isAlreadyStored, rpcFailure } from './supabase-driver-backend';

const DOMAIN = 'drivers.fleetops.app';
const VEHICLE: RemoteVehicle = {
  id: 'veh-1',
  plateNumber: 'AAA-123-MC',
  fleetNumber: 'F-01',
  make: 'Scania',
  model: 'R450',
  type: 'truck_tractor',
  fuelType: 'diesel',
  odometerKm: 120_000,
  tankCapacityL: 600,
};

const PROFILE: RemoteProfile = {
  driver: {
    id: 'drv-1',
    organizationId: 'org-1',
    employeeNumber: 'M-07',
    firstName: 'Armando',
    lastName: 'Tembe',
    phone: '84 123 4567',
    licenceNumber: 'L-1',
    licenceCategory: 'C+E',
    licenceExpiry: null,
    crossBorderAuthorized: true,
    status: 'active',
    assignedVehicleId: 'veh-1',
  },
  organization: {
    id: 'org-1',
    displayName: 'Alfa Transportes',
    phone: '',
    timeZone: 'Africa/Maputo',
    reportingCurrency: 'ZWL',
    defaultLanguage: 'pt-MZ',
  },
  vehicle: VEHICLE,
  trailer: {
    id: 'trl-1',
    plateNumber: 'TRL-9',
    fleetNumber: null,
    type: 'skeletal',
    capacityTonnes: 30,
  },
};

function remoteTrip(patch: Partial<RemoteTrip> = {}): RemoteTrip {
  return {
    id: 'trip-1',
    reference: 'TR-0001',
    status: 'in_transit',
    customerName: 'Cimentos da Beira',
    customerReference: 'PO-77',
    origin: { city: 'Beira', country: 'MZ', site: 'Porto da Beira' },
    destination: { city: 'Mutare', country: 'ZW', site: 'Mutare — Armazém' },
    waypoints: ['Beira', 'Dondo', 'Machipanda', 'Mutare'],
    crossBorder: true,
    borderPost: 'Machipanda / Forbes',
    plannedDistanceKm: 300,
    actualDistanceKm: null,
    cargo: {
      type: 'container',
      description: 'Cimento',
      weightTonnes: 28.5,
      containerRef: 'MSKU1234567',
      sealNumber: null,
    },
    plannedDeparture: '2026-10-25T06:00:00+02:00',
    plannedArrival: '2026-10-25T16:00:00+02:00',
    actualDeparture: '2026-10-25T06:20:00+02:00',
    actualArrival: null,
    driverStep: null,
    driverStepAt: null,
    declineReason: null,
    declinedAt: null,
    endOdometerKm: null,
    delayReason: null,
    notes: 'Entregar no portão 2.\n\nLigar ao cliente à chegada.',
    vehicle: VEHICLE,
    trailer: null,
    updatedAt: '2026-10-25T06:20:00+02:00',
    ...patch,
  };
}

/** The backend as the repositories see it; every call can be made to fail. */
@Injectable()
class FakeBackend extends DriverBackend {
  pin = '493027';
  mustChangePin = true;
  profileAnswer: RemoteProfile | BackendError = PROFILE;
  tripsAnswer: RemoteTrip[] | BackendError = [remoteTrip()];
  signedIn = false;
  lastEmail = '';
  readonly operations: RemoteOperation[] = [];
  /** Answers in order; afterwards everything is accepted. */
  operationAnswers: (RemoteOperationAnswer | BackendError)[] = [];
  /** Runs while a request for the trips is under way. */
  duringTrips: () => Promise<void> = async () => undefined;

  async signIn(email: string, pin: string): Promise<{ mustChangePin: boolean }> {
    this.lastEmail = email;
    if (pin !== this.pin) {
      throw new BackendError('invalidCredentials');
    }
    this.signedIn = true;
    return { mustChangePin: this.mustChangePin };
  }

  async signOut(): Promise<void> {
    this.signedIn = false;
  }

  async hasLogin(): Promise<boolean> {
    return this.signedIn;
  }

  async changePin(pin: string): Promise<void> {
    if (pin === this.pin) {
      throw new BackendError('samePin');
    }
    this.pin = pin;
    this.mustChangePin = false;
  }

  async profile(): Promise<RemoteProfile> {
    return answer(this.profileAnswer);
  }

  async trips(): Promise<RemoteTrip[]> {
    const trips = answer(this.tripsAnswer);
    await this.duringTrips();
    return trips;
  }

  async applyOperation(operation: RemoteOperation): Promise<RemoteOperationAnswer> {
    this.operations.push(operation);
    this.calls.push(`trip:${operation.action}`);
    return answer(this.operationAnswers.shift() ?? { result: 'accepted' });
  }

  /** What the office has, by id. */
  readonly office = new Map<string, RemoteExpense>();
  readonly submissions: RemoteExpenseSubmission[] = [];
  readonly files = new Map<string, Blob>();
  readonly calls: string[] = [];
  expenseAnswers: (RemoteExpenseAnswer | BackendError)[] = [];
  uploadFailures = 0;
  private readonly applied = new Set<string>();

  async expenses(): Promise<RemoteExpense[]> {
    answer(this.profileAnswer);
    return [...this.office.values()].map((expense) => ({ ...expense }));
  }

  async submitExpense(sent: RemoteExpenseSubmission): Promise<RemoteExpenseAnswer> {
    this.submissions.push(sent);
    this.calls.push(`expense:${sent.supplier}`);
    const scripted = this.expenseAnswers.shift();
    if (scripted) {
      return answer(scripted);
    }
    const stored = this.office.get(sent.id);
    if (this.applied.has(sent.operationId)) {
      return { result: 'duplicate', receiptFileName: stored?.receiptFileName };
    }
    this.applied.add(sent.operationId);
    const receiptFileName =
      stored?.receiptFileName === sent.receiptFileName ? sent.receiptFileName : null;
    this.office.set(sent.id, {
      ...sent,
      reference: 'DSP-00001',
      status: sent.category === 'fuel' ? 'recorded' : 'pending',
      submittedAt: sent.submittedAt!,
      receiptFileName,
      createdAt: sent.submittedAt!,
      updatedAt: sent.submittedAt!,
    });
    return { result: 'accepted', receiptFileName };
  }

  async uploadFile(path: string, file: Blob): Promise<void> {
    this.calls.push('upload');
    if (this.uploadFailures > 0) {
      this.uploadFailures -= 1;
      throw new BackendError('unavailable');
    }
    this.files.set(path, file);
  }

  async confirmReceipt(expenseId: string, fileName: string): Promise<RemoteOperationAnswer> {
    this.calls.push('confirm');
    const stored = this.office.get(expenseId);
    if (!stored || ![...this.files.keys()].some((path) => path.endsWith(`${expenseId}/${fileName}`))) {
      return { result: 'retryable', code: 'receiptMissing' };
    }
    stored.receiptFileName = fileName;
    return { result: 'accepted' };
  }

  /** Proofs of delivery the office has, by id. */
  readonly proofs = new Map<string, RemoteDelivery>();
  readonly deliveriesSent: RemoteDeliverySubmission[] = [];
  deliveryAnswers: (RemoteRecordAnswer | BackendError)[] = [];
  /** Runs while a request for the deliveries is under way. */
  duringDeliveries: () => Promise<void> = async () => undefined;

  async deliveries(): Promise<RemoteDelivery[]> {
    const proofs = [...this.proofs.values()].map((proof) => ({ ...proof }));
    await this.duringDeliveries();
    return proofs;
  }

  async submitDelivery(sent: RemoteDeliverySubmission): Promise<RemoteRecordAnswer> {
    this.deliveriesSent.push(sent);
    this.calls.push(`delivery:${sent.outcome}`);
    const scripted = this.deliveryAnswers.shift();
    if (scripted) {
      return answer(scripted);
    }
    const known = this.proofs.get(sent.id);
    if (known) {
      return { result: 'duplicate', receivedFiles: known.receivedFiles };
    }
    this.proofs.set(sent.id, { ...sent, receivedFiles: [], createdAt: sent.deliveredAt });
    return { result: 'accepted', receivedFiles: [] };
  }

  async confirmDeliveryFiles(deliveryId: string): Promise<RemoteRecordAnswer> {
    this.calls.push('confirmFiles');
    const proof = this.proofs.get(deliveryId)!;
    proof.receivedFiles = [...this.files.keys()]
      .filter((path) => path.includes(`/deliveries/${deliveryId}/`))
      .map((path) => path.split('/').pop()!);
    return { result: 'accepted', receivedFiles: proof.receivedFiles };
  }

  /** Incidents and inspections the office has, by id. */
  readonly reports = {
    incidents: new Map<string, RemoteIncident>(),
    inspections: new Map<string, RemoteInspection>(),
  };
  incidentAnswers: (RemoteRecordAnswer | BackendError)[] = [];
  /** Runs while a request for the inspections is under way. */
  duringInspections: () => Promise<void> = async () => undefined;

  async incidents(): Promise<RemoteIncident[]> {
    return [...this.reports.incidents.values()].map((incident) => ({ ...incident }));
  }

  async submitIncident(sent: RemoteIncidentSubmission): Promise<RemoteRecordAnswer> {
    this.calls.push(`incident:${sent.type}`);
    const scripted = this.incidentAnswers.shift();
    if (scripted) {
      return answer(scripted);
    }
    const known = this.reports.incidents.get(sent.id);
    if (known) {
      return { result: 'duplicate', receivedFiles: known.receivedFiles };
    }
    this.reports.incidents.set(sent.id, {
      ...sent,
      reference: `INC-${sent.id.slice(0, 6).toUpperCase()}`,
      source: sent.inspectionId ? 'inspection' : 'driver',
      receivedFiles: [],
      status: 'open',
      response: '',
      createdAt: sent.occurredAt,
      updatedAt: sent.occurredAt,
    });
    return { result: 'accepted', receivedFiles: [] };
  }

  async inspections(): Promise<RemoteInspection[]> {
    const inspections = [...this.reports.inspections.values()].map((inspection) => ({ ...inspection }));
    await this.duringInspections();
    return inspections;
  }

  async submitInspection(sent: RemoteInspectionSubmission): Promise<RemoteRecordAnswer> {
    this.calls.push('inspection');
    const known = this.reports.inspections.get(sent.id);
    if (known) {
      return { result: 'duplicate', receivedFiles: known.receivedFiles };
    }
    this.reports.inspections.set(sent.id, {
      ...sent,
      hasSafetyCriticalFailure: sent.items.some((item) => item.safetyCritical && item.result === 'fail'),
      receivedFiles: [],
      createdAt: sent.submittedAt,
    });
    return { result: 'accepted', receivedFiles: [] };
  }

  async confirmReportFiles(kind: RemoteReportKind, id: string): Promise<RemoteRecordAnswer> {
    this.calls.push(`confirm:${kind}`);
    const report = this.reports[kind].get(id)!;
    report.receivedFiles = [...this.files.keys()]
      .filter((path) => path.includes(`/${kind}/${id}/`))
      .map((path) => path.split('/').pop()!);
    return { result: 'accepted', receivedFiles: report.receivedFiles };
  }

  readonly positions: RemotePosition[] = [];
  positionAnswers: (RemoteOperationAnswer | BackendError)[] = [];

  async submitPosition(sent: RemotePosition): Promise<RemoteOperationAnswer> {
    this.calls.push('position');
    const result = answer(this.positionAnswers.shift() ?? { result: 'accepted' as const });
    this.positions.push(sent);
    return result;
  }

  documentsAnswer: RemoteDocument[] = [];
  inbox: RemoteNotification[] = [];
  readonly markedRead: string[][] = [];
  readonly devices = new Map<string, string>();
  downloads = 0;
  /** Runs while a file is on its way. */
  duringDownload: () => Promise<void> = async () => undefined;

  async documents(): Promise<RemoteDocument[]> {
    return this.documentsAnswer.map((document) => ({ ...document }));
  }

  async downloadFile(path: string): Promise<Blob | null> {
    this.downloads += 1;
    await this.duringDownload();
    return this.files.get(path) ?? null;
  }

  async notifications(): Promise<RemoteNotification[]> {
    return this.inbox.map((notification) => ({ ...notification }));
  }

  async markNotificationsRead(ids: readonly string[]): Promise<void> {
    this.markedRead.push([...ids]);
    this.inbox = this.inbox.map((item) => (ids.includes(item.id) ? { ...item, readAt: item.createdAt } : item));
  }

  async registerDevice(token: string, language: 'pt' | 'en'): Promise<void> {
    answer(this.profileAnswer);
    this.devices.set(token, language);
  }

  async unregisterDevice(token: string): Promise<void> {
    if (!this.signedIn) {
      throw new BackendError('loginExpired');
    }
    this.devices.delete(token);
  }

  async fileUrl(path: string): Promise<string | null> {
    return this.files.has(path) ? `https://files.test/${path}` : null;
  }
}

function answer<T>(value: T | BackendError): T {
  if (value instanceof BackendError) {
    throw value;
  }
  return value;
}

describe('driver login alias', () => {
  it('builds the same alias as the driver-access function', () => {
    expect(loginPhone('84 123 4567')).toBe('258841234567');
    expect(loginPhone('+258 84 123 4567')).toBe('258841234567');
    expect(loginPhone('00258841234567')).toBe('258841234567');
    expect(loginPhone('+27 82 555 0199')).toBe('27825550199');
    expect(loginAlias('841234567', DOMAIN)).toBe(`258841234567@${DOMAIN}`);
  });

  it('refuses what cannot be a phone number', () => {
    expect(loginPhone('12345')).toBeNull();
    expect(loginPhone('armando@pungwe.demo')).toBeNull();
    expect(loginAlias('', DOMAIN)).toBeNull();
  });

  it('accepts only six digits as a PIN', () => {
    expect(isValidPin('493027')).toBe(true);
    expect(isValidPin('49302')).toBe(false);
    expect(isValidPin('49302a')).toBe(false);
  });
});

describe('trips of the backend', () => {
  const owner = { driverId: 'drv-1', organizationId: 'org-1' };

  it('shows the statuses of dispatch with the statuses of the app', () => {
    const statuses = [
      ['planned', null, 'assigned'],
      ['preparing', null, 'assigned'],
      ['planned', 'accepted', 'accepted'],
      ['preparing', 'accepted', 'accepted'],
      ['preparing', 'ready_to_depart', 'readyToDepart'],
      ['in_transit', null, 'inTransit'],
      ['delayed', null, 'delayed'],
      ['in_transit', 'arrived', 'arrived'],
      ['delivered', null, 'delivered'],
      ['completed', null, 'completed'],
      ['cancelled', null, 'cancelled'],
      ['something_new', null, 'assigned'],
    ] as [RemoteTrip['status'], RemoteTrip['driverStep'], string][];
    for (const [status, driverStep, expected] of statuses) {
      expect(mapTripStatus({ status, driverStep })).toBe(expected);
    }
  });

  it('shows what holds the trip back, and where it goes on afterwards', () => {
    const cases: [Partial<RemoteTrip>, string, string | null][] = [
      [{ status: 'delayed', block: 'incident' }, 'incidentReported', 'inTransit'],
      [{ driverStep: 'arrived', block: 'incident' }, 'incidentReported', 'arrived'],
      [{ status: 'preparing', driverStep: 'ready_to_depart', block: 'incident' }, 'incidentReported', 'readyToDepart'],
      [{ status: 'preparing', driverStep: 'accepted', block: 'inspection' }, 'inspectionRequired', null],
      [{ status: 'completed', block: 'incident' }, 'completed', null],
      [{ block: 'something_new' as never }, 'inTransit', null],
    ];
    for (const [patch, status, resumeStatus] of cases) {
      expect(mapTrip(remoteTrip(patch), owner)).toMatchObject({ status, resumeStatus });
    }
    const arrivedAt = '2026-10-25T15:30:00+02:00';
    const stopped = mapTrip(
      remoteTrip({ driverStep: 'arrived', driverStepAt: arrivedAt, block: 'incident' }),
      owner,
    );
    expect(stopped.actualArrival).toBe(arrivedAt);
    expect(stopped.stops.at(-1)?.status).toBe('arrived');
    expect(mapTrip(remoteTrip(), owner).requiresPreTripInspection).toBe(false);
    expect(mapTrip(remoteTrip({ inspectionRequired: true }), owner).requiresPreTripInspection).toBe(true);
  });

  it('takes over what the driver recorded', () => {
    const arrivedAt = '2026-10-25T15:30:00+02:00';
    const arrived = mapTrip(
      remoteTrip({ driverStep: 'arrived', driverStepAt: arrivedAt, endOdometerKm: 120_300 }),
      owner,
    );
    expect(arrived).toMatchObject({
      status: 'arrived',
      actualArrival: arrivedAt,
      endOdometerKm: 120_300,
    });
    expect(arrived.stops.map((stop) => stop.status)).toEqual([
      'departed',
      'departed',
      'departed',
      'arrived',
    ]);
    const declined = mapTrip(
      remoteTrip({ status: 'planned', declineReason: 'Estou doente', declinedAt: arrivedAt }),
      owner,
    );
    expect(declined.declineRequest).toMatchObject({ note: 'Estou doente', requestedAt: arrivedAt });
  });

  it('tells a revoked driver from a lost login and from wrong data', () => {
    expect(
      rpcFailure({ code: '42501', message: 'this account has no driver access' }, 403),
    ).toBe('noDriverAccess');
    expect(rpcFailure({ code: '42501', message: 'permission denied for function' }, 401)).toBe(
      'loginExpired',
    );
    expect(rpcFailure({ code: 'PGRST301' }, 401)).toBe('loginExpired');
    expect(rpcFailure({ code: '22P02' }, 400)).toBe('rejected');
    expect(rpcFailure({ code: 'PGRST202' }, 404)).toBe('unavailable');
    expect(rpcFailure({}, 503)).toBe('unavailable');
  });

  it('builds the route from origin, the places in between and destination', () => {
    const trip = mapTrip(remoteTrip(), owner);
    expect(trip.stops.map((stop) => [stop.type, stop.name, stop.status])).toEqual([
      ['pickup', 'Porto da Beira', 'departed'],
      ['waypoint', 'Dondo', 'pending'],
      ['border', 'Machipanda', 'pending'],
      ['delivery', 'Mutare — Armazém', 'pending'],
    ]);
    expect(trip.stops.map((stop) => stop.sequence)).toEqual([1, 2, 3, 4]);
    expect(trip.cargo).toMatchObject({
      description: 'Cimento',
      weightKg: 28_500,
      containerNumbers: ['MSKU1234567'],
      sealNumbers: [],
    });
    expect(trip.instructions).toEqual(['Entregar no portão 2.', 'Ligar ao cliente à chegada.']);
    expect(trip).toMatchObject({
      driverId: 'drv-1',
      organizationId: 'org-1',
      vehicleId: 'veh-1',
      trailerId: null,
      crossBorder: true,
    });
  });

  it('marks the route as travelled once the trip has arrived', () => {
    const delivered = mapTrip(
      remoteTrip({ status: 'delivered', actualArrival: '2026-10-25T15:40:00+02:00' }),
      owner,
    );
    expect(delivered.stops.map((stop) => stop.status)).toEqual([
      'departed',
      'departed',
      'departed',
      'arrived',
    ]);
    const planned = mapTrip(
      remoteTrip({ status: 'planned', actualDeparture: null, waypoints: [] }),
      owner,
    );
    expect(planned.stops.map((stop) => stop.status)).toEqual(['pending', 'pending']);
  });
});

describe('expenses of the backend', () => {
  const owner = { driverId: 'drv-1', organizationId: 'org-1' };
  const id = '3f2c8a52-7b1d-4c1e-9a53-0f4a5b6c7d8e';
  const remote: RemoteExpense = {
    id,
    reference: 'DSP-00007',
    category: 'tolls',
    amount: 250.5,
    currency: 'MZN',
    paidAt: '2026-10-24T10:00:00+02:00',
    supplier: 'TRAC',
    description: '',
    odometerKm: null,
    tripId: null,
    vehicleId: null,
    status: 'pending',
    submittedAt: '2026-10-24T10:05:00+02:00',
    receiptFileName: 'receipt-att-1.jpg',
    createdAt: '2026-10-24T10:05:00+02:00',
    updatedAt: '2026-10-24T10:05:00+02:00',
  };

  it('shows them in the terms of the app', () => {
    expect(mapExpense(remote, owner)).toMatchObject({
      id: `exp-${id}`,
      status: 'submitted',
      amount: { amountMinor: 25_050, currency: 'MZN' },
      vehicleId: '',
      receipt: { storage: 'remote', path: `org-1/expenses/${id}/receipt-att-1.jpg` },
    });
    expect(mapExpense({ ...remote, category: 'border_fees' }, owner).category).toBe('other');
    expect(
      mapExpense(
        { ...remote, category: 'fuel', status: 'recorded', litres: 300, pricePerLitre: 86.25 },
        owner,
      ),
    ).toMatchObject({
      status: 'recorded',
      fuel: { litres: 300, pricePerLitre: { amountMinor: 8_625 }, station: 'TRAC' },
      receipt: { path: `org-1/fuel/${id}/receipt-att-1.jpg` },
    });
  });

  it('knows a photo that had arrived before', () => {
    expect(isAlreadyStored({ message: 'The resource already exists', statusCode: '409' })).toBe(true);
    expect(isAlreadyStored({ message: 'new row violates row-level security policy' })).toBe(false);
  });
});

function remoteDocument(patch: Partial<RemoteDocument> = {}): RemoteDocument {
  return {
    id: 'doc-1',
    reference: 'DOC-0001',
    type: 'insurance',
    title: 'Seguro AAA-123-MC',
    entityType: 'vehicle',
    entityId: 'veh-1',
    entityLabel: 'AAA-123-MC',
    issuer: 'EMOSE',
    issueDate: '2026-01-01',
    expiryDate: '2026-11-05',
    fileName: 'seguro.pdf',
    fileSizeKb: 200,
    updatedAt: '2026-10-01T09:00:00+02:00',
    ...patch,
  };
}

function remoteNotification(patch: Partial<RemoteNotification> = {}): RemoteNotification {
  return {
    id: 'n-1',
    type: 'tripScheduleChanged',
    params: { reference: 'TR-0001', destination: 'Mutare' },
    priority: 'high',
    entityType: 'trip',
    entityId: 'trip-1',
    createdAt: '2026-10-25T11:00:00+02:00',
    readAt: null,
    ...patch,
  };
}

describe('documents and notifications of the backend', () => {
  it('shows documents in the terms of the app and keeps the copy of the same file', () => {
    const first = mapDocument(remoteDocument(), 'org-1', null);
    expect(first).toMatchObject({
      type: 'insurance',
      ownerType: 'vehicle',
      ownerLabel: 'AAA-123-MC',
      file: { storage: 'remote', path: 'org-1/documents/doc-1/seguro.pdf', mimeType: 'application/pdf' },
      localFile: null,
    });
    expect(mapDocument(remoteDocument({ type: 'road_tax' }), 'org-1', null).type).toBe('roadTax');
    expect(mapDocument(remoteDocument({ type: 'something_new', fileName: null }), 'org-1', null)).toMatchObject({ type: 'other', file: null });

    const opened = { ...first, localFile: { ...first.file!, storage: 'indexeddb' as const, path: null } };
    expect(mapDocument(remoteDocument({ title: 'Seguro 2026' }), 'org-1', opened).localFile).toBe(opened.localFile);
    expect(mapDocument(remoteDocument({ fileName: 'novo.pdf' }), 'org-1', opened).localFile).toBeNull();
    expect(mapDocument(remoteDocument({ fileSizeKb: 90 }), 'org-1', opened).localFile).toBeNull();
  });

  it('points a notification at the record on this phone', () => {
    const owner = { driverId: 'drv-1', organizationId: 'org-1' };
    expect(mapNotification(remoteNotification(), owner, null)).toMatchObject({
      titleKey: 'notifications.types.tripScheduleChanged.title',
      entity: { type: 'trip', id: 'trip-1' },
    });
    expect(mapNotification(remoteNotification({ type: 'expenseApproved', entityType: 'expense', entityId: 'e1' }), owner, null)?.entity?.id).toBe('exp-e1');
    expect(mapNotification(remoteNotification({ type: 'incidentFollowUp', entityType: 'incident', entityId: 'i1' }), owner, null)?.entity?.id).toBe('inc-i1');
    expect(mapNotification(remoteNotification({ type: 'something_new' }), owner, null)).toBeNull();
  });
});

/** What the driver fills in at the destination; the signature is not a stored file. */
function proof(patch: Partial<DeliverySubmission> = {}): DeliverySubmission {
  const signature = {
    id: 'sig',
    kind: 'signature',
    mimeType: 'image/png',
    sizeBytes: 10,
    createdAt: '',
    storage: 'indexeddb',
    path: null,
  } as const;
  return {
    outcome: 'full',
    receiverName: 'Rui Nhantumbo',
    receiverRole: 'Storekeeper',
    notes: '',
    lines: [],
    failureReason: null,
    hasSignature: true,
    signature,
    photos: [],
    locationNote: '',
    ...patch,
  };
}

describe('driver app on the backend', () => {
  let backend: FakeBackend;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        ...provideTestEnvironment({
          demoMode: false,
          features: BACKEND_FEATURES,
          backend: {
            supabaseUrl: 'http://backend.test',
            supabaseAnonKey: 'anon',
            driverLoginDomain: DOMAIN,
            push: true,
          },
        }),
        provideSupabaseDataAccess(),
        { provide: DriverBackend, useClass: FakeBackend },
      ],
    });
    backend = TestBed.inject(DriverBackend) as FakeBackend;
  });

  describe('documents', () => {
    const FILE = 'org-1/documents/doc-1/seguro.pdf';
    const stored = () => (TestBed.inject(AttachmentStore) as MemoryAttachmentStore).files;
    const documents = () => TestBed.inject(DocumentService);
    let shown: string[];
    beforeEach(() => {
      shown = [];
      vi.spyOn(TestBed.inject(FileOpener), 'open').mockImplementation(async (file) => {
        shown.push(file.mimeType);
        return true;
      });
      backend.documentsAnswer = [remoteDocument()];
      backend.files.set(FILE, new Blob(['pdf']));
    });
    const reload = async () => {
      fixedClock().advance(60_000);
      await documents().load();
    };

    it('open with a connection once, and without one afterwards', async () => {
      await signIn();
      const connectivity = TestBed.inject(ConnectivityService);
      const [document] = documents().documents();
      vi.spyOn(connectivity, 'online').mockReturnValue(false);
      expect(await documents().open(document)).toBe('notHere');
      vi.mocked(connectivity.online).mockReturnValue(true);
      expect(await documents().open(document)).toBe('opened');
      vi.mocked(connectivity.online).mockReturnValue(false);
      await reload();
      expect(await documents().open(documents().documents()[0])).toBe('opened');
      expect(shown).toEqual(['application/pdf', 'application/pdf']);
      expect(backend.downloads).toBe(1);
    });

    it('leave the phone when the office replaces them, takes them away, or the driver signs out', async () => {
      await signIn();
      await documents().open(documents().documents()[0]);
      expect(stored().size).toBe(1);
      backend.documentsAnswer = [remoteDocument({ fileName: 'novo.pdf' })];
      await reload();
      expect(stored().size).toBe(0);
      expect(await documents().open(documents().documents()[0])).toBe('notHere');

      backend.files.set('org-1/documents/doc-1/novo.pdf', new Blob(['pdf']));
      await documents().open(documents().documents()[0]);
      expect(stored().size).toBe(1);
      await TestBed.inject(AppSessionService).signOut();
      expect(stored().size).toBe(0);
      expect(await TestBed.inject(LocalDatabase).getAll('documents')).toEqual([]);
    });

    it('do not stay when the driver signs out while one is on its way', async () => {
      await signIn();
      const [document] = documents().documents();
      backend.duringDownload = () => TestBed.inject(AppSessionService).signOut();
      expect(await documents().open(document)).toBe('notHere');
      expect(stored().size).toBe(0);
    });

    it('are shown with their truck, and with the trip they belong to', async () => {
      useTranslations('en');
      backend.documentsAnswer = [
        remoteDocument(),
        remoteDocument({ id: 'doc-2', type: 'waybill', title: 'Guia TR-0001', entityType: 'trip', entityId: 'trip-1', entityLabel: 'TR-0001', expiryDate: null }),
        remoteDocument({ id: 'doc-3', title: 'Seguro de outro camião', entityId: 'veh-2', entityLabel: 'BBB-1', expiryDate: '2027-11-05' }),
      ];
      await signIn();
      const page = TestBed.createComponent(DocumentListPage);
      await page.whenStable();
      page.detectChanges();
      const text = page.nativeElement.textContent;
      expect(text).toContain('Seguro AAA-123-MC');
      expect(text).toContain('Waybill');
      expect(page.nativeElement.querySelectorAll('.doc__file button')).toHaveLength(3);

      const trip = TestBed.createComponent(TripDetailsPage);
      trip.componentRef.setInput('tripId', 'trip-1');
      await vi.waitFor(() => {
        trip.detectChanges();
        expect(trip.nativeElement.textContent).toContain('Guia TR-0001');
      });
      // The truck's insurance is about to expire; another truck's is not this trip's business.
      expect(trip.nativeElement.textContent).toContain('Seguro AAA-123-MC');
      expect(trip.nativeElement.textContent).not.toContain('Seguro de outro camião');
    });
  });

  describe('notifications', () => {
    const center = () => TestBed.inject(NotificationCenter);
    const reload = async () => {
      fixedClock().advance(60_000);
      await center().load();
    };

    it('come from the office, next to what could not be sent from here', async () => {
      backend.inbox = [remoteNotification(), remoteNotification({ id: 'n-2', type: 'something_new' })];
      await signIn();
      expect(center().notifications().map((n) => n.id)).toEqual(['n-1']);
      await center().add('syncFailed', {}, null, 'high', 'ntf-sync-1');
      backend.inbox = [remoteNotification({ id: 'n-3', type: 'tripCancelled' })];
      await reload();
      expect(center().notifications().map((n) => n.id).sort()).toEqual(['n-3', 'ntf-sync-1']);
      await center().markAllRead();
      expect(center().unreadCount()).toBe(0);
      await vi.waitFor(() => expect(backend.markedRead).toEqual([['n-3']]));
    });

    it('read without a connection stay read, and the office hears of it later', async () => {
      backend.inbox = [remoteNotification()];
      await signIn();
      const connectivity = TestBed.inject(ConnectivityService);
      vi.spyOn(connectivity, 'online').mockReturnValue(false);
      await center().markRead('n-1');
      expect(backend.markedRead).toEqual([]);
      vi.mocked(connectivity.online).mockReturnValue(true);
      await reload();
      expect(center().unreadCount()).toBe(0);
      expect(backend.markedRead).toEqual([['n-1']]);
      await reload();
      expect(backend.markedRead).toHaveLength(1);
    });

    it('open the trip they are about', async () => {
      useTranslations('en');
      backend.inbox = [remoteNotification(), remoteNotification({ id: 'n-2', type: 'tripRemoved' })];
      await signIn();
      const page = TestBed.createComponent(NotificationListPage);
      page.detectChanges();
      expect(page.nativeElement.textContent).toContain('Times for TR-0001 changed');
      expect(page.nativeElement.textContent).toContain('Trip no longer yours');
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      for (const row of page.nativeElement.querySelectorAll('.notification')) {
        row.click();
        await page.whenStable();
      }
      await vi.waitFor(() => expect(navigate.mock.calls.map(([url]) => url).sort()).toEqual(['/trips', '/trips/trip-1']));
    });
  });

  describe('push messages', () => {
    const phone = () => TestBed.inject(PushPlatform) as FakePushPlatform;
    const push = () => TestBed.inject(PushService);
    beforeEach(() => {
      phone().available = true;
      useTranslations('pt-MZ');
    });

    it('wait for the driver to allow them', async () => {
      await signIn();
      await vi.waitFor(() => expect(push().state()).toBe('off'));
      expect(phone().calls).toEqual(['listen']);

      expect(await push().enable()).toBe(true);
      expect(phone().calls).toEqual(['listen', 'ask', 'channel:Mensagens do escritório', 'register']);
      await vi.waitFor(() => expect(backend.devices).toEqual(new Map([['token-1', 'pt']])));

      await push().disable();
      expect(backend.devices.size).toBe(0);
      expect(push().state()).toBe('off');
    });

    it('say where to allow them after a refusal', async () => {
      await signIn();
      await vi.waitFor(() => expect(push().state()).toBe('off'));
      phone().answer = 'denied';
      expect(await push().enable()).toBe(false);
      expect(push().state()).toBe('blocked');
      expect(phone().calls).not.toContain('register');
    });

    it('follow the language, and are announced again when the server did not answer', async () => {
      phone().current = 'granted';
      await signIn();
      await vi.waitFor(() => expect(backend.devices.get('token-1')).toBe('pt'));
      TestBed.inject(TranslationService).language.set('en');
      TestBed.tick();
      await vi.waitFor(() => expect(backend.devices.get('token-1')).toBe('en'));

      backend.profileAnswer = new BackendError('unavailable');
      phone().events!.token('token-2');
      await Promise.resolve();
      expect(backend.devices.has('token-2')).toBe(false);
      backend.profileAnswer = PROFILE;
      await push().announce();
      expect(backend.devices.get('token-2')).toBe('en');
    });

    it('end with the login, while the server can still be told', async () => {
      phone().current = 'granted';
      await signIn();
      await vi.waitFor(() => expect(backend.devices.size).toBe(1));
      await TestBed.inject(AppSessionService).signOut();
      expect(backend.devices.size).toBe(0);
      expect(phone().calls.at(-1)).toBe('unregister');
      await phone().events!.opened({ notificationId: 'n-1' });
      expect(push().state()).toBe('unavailable');
    });

    it('bring what they are about, and open it when tapped', async () => {
      phone().current = 'granted';
      backend.tripsAnswer = [];
      await signIn();
      await vi.waitFor(() => expect(push().state()).toBe('on'));
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/');
      const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
      const toast = vi.spyOn(TestBed.inject(ToastService), 'show');

      backend.tripsAnswer = [remoteTrip()];
      backend.inbox = [remoteNotification({ type: 'tripAssigned' })];
      fixedClock().advance(60_000);
      phone().events!.received({ notificationId: 'n-1' });
      await vi.waitFor(() => expect(toast).toHaveBeenCalledWith('notifications.types.tripAssigned.title', 'info'));
      expect(TestBed.inject(TripStore).byId('trip-1')).toBeTruthy();

      phone().events!.opened({ notificationId: 'n-1' });
      await vi.waitFor(() => expect(navigate).toHaveBeenLastCalledWith('/trips/trip-1'));
      expect(TestBed.inject(NotificationCenter).unreadCount()).toBe(0);
      phone().events!.opened({ notificationId: 'gone' });
      await vi.waitFor(() => expect(navigate).toHaveBeenLastCalledWith('/notifications'));
    });

    it('do nothing in a build without Firebase', async () => {
      TestBed.inject(APP_CONFIG).backend!.push = false;
      phone().current = 'granted';
      await signIn();
      expect(phone().calls).toEqual([]);
      expect(push().state()).toBe('unavailable');
    });
  });

  const signIn = (phone = '84 123 4567', pin = '493027') =>
    TestBed.inject(AppSessionService).signIn(phone, pin);
  /** A whole pass: one already under way may have started before the last record was made. */
  const sync = async () => {
    const engine = TestBed.inject(SyncEngine);
    await vi.waitFor(() => expect(engine.state()).toBe('idle'));
    await engine.syncNow({ manual: true });
  };
  /** Lets the next read ask the backend again instead of reusing the last answer. */
  const later = () => fixedClock().advance(60_000);

  it('signs in with phone number and PIN and loads the driver and their trips', async () => {
    expect(await signIn()).toEqual({ ok: true });
    expect(backend.lastEmail).toBe(`258841234567@${DOMAIN}`);
    expect(TestBed.inject(SessionStore).session()).toMatchObject({
      driverId: 'drv-1',
      organizationId: 'org-1',
      provider: 'supabase',
      mustChangePin: true,
    });

    const context = TestBed.inject(DriverContextService);
    expect(context.driver()).toMatchObject({
      fullName: 'Armando Tembe',
      assignedVehicleId: 'veh-1',
      assignedTrailerId: 'trl-1',
    });
    expect(context.organization()).toMatchObject({
      name: 'Alfa Transportes',
      defaultCurrency: 'MZN',
      dispatch: { phone: null, isDemoValue: false },
    });
    expect(context.vehicle()?.registration).toBe('AAA-123-MC');
    expect(context.trailer()?.type).toBe('container');

    const trips = TestBed.inject(TripStore);
    expect(trips.trips().map((trip) => trip.reference)).toEqual(['TR-0001']);
    expect(trips.activeTrip()?.status).toBe('inTransit');
  });

  it('refuses a wrong PIN and a number that cannot be a phone', async () => {
    expect(await signIn('84 123 4567', '000000')).toEqual({
      ok: false,
      error: 'invalidCredentials',
    });
    expect(await signIn('not a phone', '493027')).toEqual({
      ok: false,
      error: 'invalidCredentials',
    });
    expect(TestBed.inject(SessionStore).isAuthenticated()).toBe(false);
  });

  it('does not keep the login of a driver without access', async () => {
    backend.profileAnswer = new BackendError('noDriverAccess');
    expect(await signIn()).toEqual({ ok: false, error: 'noDriverAccess' });
    expect(backend.signedIn).toBe(false);
  });

  it('replaces the PIN of the company and lifts the obligation', async () => {
    await signIn();
    const session = TestBed.inject(SessionService);
    expect(await session.changePin('493027')).toEqual({ ok: false, error: 'samePin' });
    expect(await session.changePin('12345')).toEqual({ ok: false, error: 'rejected' });
    expect(TestBed.inject(SessionStore).session()?.mustChangePin).toBe(true);

    expect(await session.changePin('271828')).toEqual({ ok: true });
    expect(TestBed.inject(SessionStore).session()?.mustChangePin).toBe(false);
    expect(backend.pin).toBe('271828');
  });

  it('follows what dispatch changes, and drops a trip given to someone else', async () => {
    await signIn();
    const trips = TestBed.inject(TripStore);
    backend.tripsAnswer = [remoteTrip({ id: 'trip-2', reference: 'TR-0002', status: 'planned' })];
    later();
    await trips.load();
    expect(trips.trips().map((trip) => [trip.reference, trip.status])).toEqual([
      ['TR-0002', 'assigned'],
    ]);
  });

  it('keeps showing the last copy without a connection or with a failing server', async () => {
    await signIn();
    const trips = TestBed.inject(TripStore);
    backend.tripsAnswer = new BackendError('unavailable');
    backend.profileAnswer = new BackendError('unavailable');
    later();
    await trips.load();
    await TestBed.inject(DriverContextService).load();
    expect(trips.error()).toBe(false);
    expect(trips.trips().map((trip) => trip.reference)).toEqual(['TR-0001']);
    expect(TestBed.inject(DriverContextService).driver()?.id).toBe('drv-1');

    backend.tripsAnswer = [];
    TestBed.inject(ConnectivityService).deviceOnline.set(false);
    later();
    await trips.load();
    expect(trips.trips().length).toBe(1);
  });

  it('leaves nothing on the phone once access is taken away', async () => {
    await signIn();
    backend.profileAnswer = new BackendError('noDriverAccess');
    backend.tripsAnswer = new BackendError('noDriverAccess');
    later();
    const context = TestBed.inject(DriverContextService);
    await context.load();
    expect(context.driver()).toBeNull();
    expect(await TestBed.inject(LocalDatabase).getAll('trips')).toEqual([]);
  });

  it('clears the data on sign-out and restores a session only while the login exists', async () => {
    await signIn();
    const session = TestBed.inject(SessionService);
    const sessions = TestBed.inject(SessionStore);

    sessions.session.set(null);
    expect(await session.restore()).toBe(true);

    backend.signedIn = false;
    sessions.session.set(null);
    expect(await session.restore()).toBe(false);

    await signIn();
    await TestBed.inject(AppSessionService).signOut();
    expect(sessions.isAuthenticated()).toBe(false);
    expect(await TestBed.inject(LocalDatabase).getAll('drivers')).toEqual([]);
  });

  describe('expenses and fuel', () => {
    const expenses = () => TestBed.inject(ExpenseService);
    const queue = () => TestBed.inject(SyncQueueService);
    const photos = () => TestBed.inject(AttachmentStore) as MemoryAttachmentStore;
    const online = (value: boolean) =>
      TestBed.inject(ConnectivityService).deviceOnline.set(value);
    const refresh = () => {
      later();
      return expenses().load();
    };
    const photo = async () =>
      ({
        ...(await photos().save(new Blob(['jpeg'], { type: 'image/jpeg' }), 'receipt')),
        kind: 'receipt',
      }) as const;
    const toll = (patch: Partial<ExpenseDraftInput> = {}): ExpenseDraftInput => ({
      category: 'tolls',
      amount: 250.5,
      currency: 'MZN',
      transactionDate: '2026-10-25T09:00:00+02:00',
      supplier: 'TRAC',
      description: '',
      odometerKm: null,
      litres: null,
      pricePerLitre: null,
      hasReceipt: false,
      tripId: 'trip-1',
      vehicleId: 'veh-1',
      station: '',
      receipt: null,
      ...patch,
    });
    const record = async (patch: Partial<ExpenseDraftInput> = {}) =>
      expenses().submit(await expenses().saveDraft(toll(patch), null));
    const only = () => expenses().expenses()[0];
    const office = () => [...backend.office.values()][0];

    beforeEach(async () => {
      useTranslations('en');
      online(true);
      await signIn();
      // What the app does by itself is part of what is tested: let the start-up settle first.
      await sync();
    });

    it('records without coverage and sends the record, the photo and the confirmation', async () => {
      online(false);
      const receipt = await photo();
      const recorded = await record({ receipt });
      expect(backend.submissions).toEqual([]);
      expect(queue().stateFor('expense', recorded.id)).toBe('pending');

      online(true);
      await sync();
      expect(backend.calls.slice(-3)).toEqual(['expense:TRAC', 'upload', 'confirm']);
      const id = recorded.id.replace('exp-', '');
      expect(backend.submissions[0]).toMatchObject({ id, amount: 250.5, tripId: 'trip-1' });
      expect([...backend.files.keys()]).toEqual([`org-1/expenses/${id}/receipt-${receipt.id}.jpg`]);
      expect(queue().stateFor('expense', recorded.id)).toBe('synced');
      // The photo taken on this phone is still the one shown.
      expect(only()).toMatchObject({ status: 'submitted', receipt: { storage: 'indexeddb' } });
    });

    it('starts again after a failed upload, without a second expense', async () => {
      backend.uploadFailures = 1;
      online(false);
      const recorded = await record({ receipt: await photo() });
      online(true);
      await sync();
      expect(queue().stateFor('expense', recorded.id)).toBe('pending');
      expect(only().status).toBe('submitted');
      await sync();
      expect(backend.submissions.map((sent) => sent.operationId)).toHaveLength(2);
      expect(new Set(backend.submissions.map((sent) => sent.operationId)).size).toBe(1);
      expect(backend.office.size).toBe(1);
      expect(office().receiptFileName).toMatch(/^receipt-/);
      expect(queue().stateFor('expense', recorded.id)).toBe('synced');
    });

    it('lets a step of the trip go before a photo', async () => {
      online(false);
      await record({ receipt: await photo() });
      await TestBed.inject(TripWorkflowService).perform('trip-1', 'arrive');
      online(true);
      await sync();
      expect(backend.calls[0]).toBe('trip:arrive');
    });

    it('shows why the office rejected it and sends the correction of the same expense', async () => {
      online(false);
      await record({ receipt: await photo() });
      online(true);
      await sync();
      Object.assign(office(), { status: 'rejected', rejectionReason: 'Wrong amount' });
      await refresh();
      expect(only()).toMatchObject({ status: 'rejected', rejectionReason: 'Wrong amount' });

      const draft = await expenses().saveDraft(
        toll({ amount: 205, receipt: only().receipt }),
        only(),
      );
      await refresh();
      expect(only().amount.amountMinor).toBe(20_500); // the draft survives a refresh
      await expenses().submit(draft);
      await sync();
      expect(backend.office.size).toBe(1);
      expect(office()).toMatchObject({ status: 'pending', amount: 205 });
      // The office already has that photo.
      expect(backend.calls.filter((call) => call === 'upload')).toHaveLength(1);
    });

    it('returns a refused expense to the drafts, says why, and forgets it once corrected', async () => {
      backend.expenseAnswers = [{ result: 'rejected', code: 'expenseTripNotYours' }];
      const recorded = await record();
      await vi.waitFor(() => expect(only().status).toBe('draft'));
      expect(only().submittedAt).toBeNull();
      await refresh();
      expect(only().id).toBe(recorded.id);

      const page = TestBed.createComponent(ExpenseDetailPage);
      page.componentRef.setInput('expenseId', recorded.id);
      await page.whenStable();
      expect(page.nativeElement.textContent).toContain('The trip chosen is not one of yours');

      const center = TestBed.createComponent(SyncCenterPage);
      await center.whenStable();
      expect(center.nativeElement.textContent).toContain('back in your drafts');
      expect(center.nativeElement.textContent).not.toContain('Try again');

      await expenses().submit(await expenses().saveDraft(toll({ tripId: null }), only()));
      await sync();
      expect(queue().refusalOf('expense', recorded.id)).toBeNull();
      expect(office()).toMatchObject({ status: 'pending', tripId: null });
    });

    it('shows the version of the office when it was already approved, or deleted', async () => {
      await record();
      await vi.waitFor(() => expect(backend.office.size).toBe(1));
      await sync();
      Object.assign(office(), { status: 'rejected', rejectionReason: 'x' });
      await refresh();
      const draft = await expenses().saveDraft(toll({ amount: 999 }), only());
      Object.assign(office(), { status: 'approved', rejectionReason: null });
      backend.expenseAnswers = [{ result: 'conflict', code: 'expenseClosed' }];
      await expenses().submit(draft);
      await sync();
      expect(only()).toMatchObject({ status: 'approved', amount: { amountMinor: 25_050 } });
      expect(queue().refusalOf('expense', draft.id)?.error?.code).toBe('expenseClosed');

      backend.office.clear();
      await refresh();
      expect(expenses().expenses()).toEqual([]);
    });

    it('treats fuel as recorded, not as waiting for approval', async () => {
      await record({
        category: 'fuel',
        amount: 25_875,
        litres: 300,
        pricePerLitre: 86.25,
        odometerKm: 120_500,
        supplier: 'Petromoc',
        station: 'Petromoc Dondo',
        fullTank: false,
      });
      await sync();
      expect(backend.submissions[0]).toMatchObject({
        category: 'fuel',
        litres: 300,
        pricePerLitre: 86.25,
        fullTank: false,
        station: 'Petromoc Dondo',
      });
      expect(only()).toMatchObject({ status: 'recorded', fuel: { fullTank: false } });
      const page = TestBed.createComponent(ExpenseDetailPage);
      page.componentRef.setInput('expenseId', only().id);
      await page.whenStable();
      expect(page.nativeElement.textContent).toContain('The office has this record');
      expect(page.nativeElement.textContent).not.toContain('Under review');
    });

    it('keeps drafts and unsent expenses with their photos through a sign-out', async () => {
      await record({ supplier: 'Sent', receipt: await photo() });
      await sync();
      online(false);
      await expenses().saveDraft(toll({ supplier: 'Draft', receipt: await photo() }), null);
      await record({ supplier: 'Unsent', receipt: await photo() });
      await TestBed.inject(AppSessionService).signOut();
      expect(photos().files.size).toBe(2);

      // Another driver on the same phone sees and sends nothing of it.
      online(true);
      const sent = backend.submissions.length;
      const theirs = new Map(backend.office);
      backend.office.clear();
      backend.profileAnswer = { ...PROFILE, driver: { ...PROFILE.driver, id: 'drv-2' } };
      later();
      await signIn();
      await sync();
      expect(expenses().expenses()).toEqual([]);
      expect(backend.submissions).toHaveLength(sent);
      await TestBed.inject(AppSessionService).signOut();

      backend.profileAnswer = PROFILE;
      theirs.forEach((expense, id) => backend.office.set(id, expense));
      later();
      await signIn();
      await sync();
      expect(expenses().expenses().map((e) => [e.supplier, e.status]).sort()).toEqual([
        ['Draft', 'draft'],
        ['Sent', 'submitted'],
        ['Unsent', 'submitted'],
      ]);
      expect([...backend.office.values()].every((e) => e.receiptFileName)).toBe(true);
    });

    it('leaves no expense or photo behind once access is taken away', async () => {
      await expenses().saveDraft(toll({ receipt: await photo() }), null);
      backend.profileAnswer = new BackendError('noDriverAccess');
      later();
      await TestBed.inject(DriverContextService).load();
      expect(await TestBed.inject(LocalDatabase).getAll('expenses')).toEqual([]);
      expect(photos().files.size).toBe(0);
    });
  });

  describe('proof of delivery', () => {
    const arrived = () =>
      remoteTrip({ driverStep: 'arrived', driverStepAt: '2026-10-25T11:00:00+02:00' });
    const trip = () => TestBed.inject(TripStore).byId('trip-1')!;
    const queue = () => TestBed.inject(SyncQueueService);
    const photos = () => TestBed.inject(AttachmentStore) as MemoryAttachmentStore;
    const local = () => TestBed.inject(LocalDatabase).getAll('deliveries');
    const online = (value: boolean) => TestBed.inject(ConnectivityService).deviceOnline.set(value);
    const refresh = () => {
      later();
      return TestBed.inject(TripStore).load();
    };
    const submit = (input = proof()) => TestBed.inject(DeliveryService).submit(trip(), input);
    const signed = async (patch: Partial<DeliverySubmission> = {}) =>
      proof({
        signature: await photos().save(new Blob(['png'], { type: 'image/png' }), 'signature'),
        photos: [await photos().save(new Blob(['jpeg'], { type: 'image/jpeg' }), 'photo')],
        ...patch,
      });
    const failedAttempt = (patch: Partial<DeliverySubmission> = {}) =>
      proof({
        outcome: 'failed',
        receiverName: '',
        signature: null,
        hasSignature: false,
        failureReason: 'siteClosed',
        notes: 'Gate closed',
        ...patch,
      });
    const officeProof = () => [...backend.proofs.values()][0];

    beforeEach(async () => {
      useTranslations('en');
      backend.tripsAnswer = [arrived()];
      online(true);
      await signIn();
      await sync();
    });

    it('records without coverage; sends the step, the record and each file', async () => {
      online(false);
      const input = await signed({ locationNote: 'Gate 2' });
      const saved = await submit(input);
      expect(trip().status).toBe('delivered');
      expect(queue().stateFor('delivery', saved.id)).toBe('pending');

      online(true);
      await sync();
      expect(backend.calls.slice(-6)).toEqual(['trip:deliver', 'delivery:full', 'upload', 'confirmFiles', 'upload', 'confirmFiles']);
      const id = saved.id.replace('dlv-', '');
      const files = [`signature-${input.signature!.id}.png`, `photo-${input.photos[0].id}.jpg`];
      expect(backend.deliveriesSent[0]).toMatchObject({
        id,
        tripId: 'trip-1',
        receiverName: 'Rui Nhantumbo',
        location: 'Gate 2',
        signatureFileName: files[0],
        photoFileNames: [files[1]],
      });
      expect([...backend.files.keys()]).toEqual(files.map((name) => `org-1/deliveries/${id}/${name}`));
      expect(queue().stateFor('delivery', saved.id)).toBe('synced');

      // The files on this phone are still the ones shown.
      backend.tripsAnswer = [remoteTrip({ status: 'delivered' })];
      await refresh();
      expect((await local())[0]).toMatchObject({ id: saved.id, signature: { storage: 'indexeddb' } });
    });

    it('goes on with the missing files after the signal was lost', async () => {
      online(false);
      const saved = await submit(await signed());
      online(true);
      const upload = backend.uploadFile.bind(backend);
      let uploads = 0;
      vi.spyOn(backend, 'uploadFile').mockImplementation((path, file) => {
        uploads += 1;
        return uploads === 2 ? Promise.reject(new BackendError('unavailable')) : upload(path, file);
      });
      await sync();
      expect(queue().stateFor('delivery', saved.id)).toBe('pending');
      expect(officeProof().receivedFiles).toHaveLength(1);
      await sync();
      expect(queue().stateFor('delivery', saved.id)).toBe('synced');
      expect(officeProof().receivedFiles).toHaveLength(2);
      expect(uploads).toBe(3);
      expect(backend.proofs.size).toBe(1);
    });

    it('sends a failed delivery once and lets the driver try again', async () => {
      await submit(failedAttempt());
      await sync();
      expect(trip().status).toBe('arrived');
      expect(backend.operations).toEqual([]);
      expect(officeProof()).toMatchObject({ outcome: 'failed', failureReason: 'siteClosed', notes: 'Gate closed' });
      expect(queue().openOperations()).toEqual([]);

      const page = TestBed.createComponent(TripDetailsPage);
      page.componentRef.setInput('tripId', 'trip-1');
      await vi.waitFor(() => {
        page.detectChanges();
        expect(page.nativeElement.textContent).toContain('Record a new delivery attempt');
      });
      fixedClock().advance(60_000);
      await submit();
      expect(trip().status).toBe('delivered');
    });

    it('adds the proof of a trip that dispatch had already marked as delivered', async () => {
      backend.tripsAnswer = [remoteTrip({ status: 'delivered' })];
      await refresh();
      const page = TestBed.createComponent(TripDetailsPage);
      page.componentRef.setInput('tripId', 'trip-1');
      await vi.waitFor(() => {
        page.detectChanges();
        expect(page.nativeElement.textContent).toContain('Add proof of delivery');
      });
      await submit();
      await sync();
      expect(backend.calls.at(-1)).toBe('delivery:full');
      expect(backend.operations).toEqual([]);
      await expect(submit()).rejects.toThrow();
    });

    it('does not record a delivery on a trip that changed while the form was open', async () => {
      const shown = trip();
      backend.tripsAnswer = [remoteTrip({ status: 'cancelled' })];
      await refresh();
      await expect(TestBed.inject(DeliveryService).submit(shown, proof())).rejects.toThrow();
      expect(await local()).toEqual([]);
      expect(queue().operations()).toEqual([]);
    });

    it('asks in the form what is missing when the trip has no quantities', async () => {
      const page = TestBed.createComponent(DeliveryPage);
      page.componentRef.setInput('tripId', 'trip-1');
      const text = () => page.nativeElement.textContent as string;
      const click = (label: string) =>
        [...(page.nativeElement as HTMLElement).querySelectorAll('button')]
          .find((button) => button.textContent?.includes(label))
          ?.click();
      await vi.waitFor(() => {
        page.detectChanges();
        expect(text()).toContain('Partial delivery');
      });
      expect(text()).not.toContain('Quantities');
      click('Partial delivery');
      page.detectChanges();
      expect(text()).toContain('What is missing or damaged?');
      click('Confirm delivery');
      page.detectChanges();
      expect(text()).toContain('Describe what is missing or damaged.');
    });

    it('shows the proof the office has when another one is refused', async () => {
      const theirs = '3f2c8a52-7b1d-4c1e-9a53-0f4a5b6c7d8e';
      online(false);
      await submit();
      backend.deliveryAnswers = [{ result: 'conflict', code: 'deliveryExists' }];
      backend.tripsAnswer = [remoteTrip({ status: 'delivered' })];
      backend.proofs.set(theirs, {
        id: theirs,
        tripId: 'trip-1',
        outcome: 'full',
        failureReason: null,
        receiverName: 'Ana',
        receiverRole: '',
        notes: '',
        location: '',
        deliveredAt: '2026-10-25T11:30:00+02:00',
        signatureFileName: 'signature-x.png',
        photoFileNames: [],
        receivedFiles: ['signature-x.png'],
        createdAt: '2026-10-25T11:30:00+02:00',
      });
      online(true);
      await sync();
      expect(await local()).toMatchObject([
        { receiverName: 'Ana', signature: { storage: 'remote', path: `org-1/deliveries/${theirs}/signature-x.png` } },
      ]);
      const center = TestBed.createComponent(SyncCenterPage);
      await center.whenStable();
      expect(center.nativeElement.textContent).toContain('already has a proof of delivery');
      expect(center.nativeElement.textContent).toContain('Call the office');
      expect(center.nativeElement.textContent).not.toContain('Send my version again');
    });

    it('keeps on the phone what the server refused until the driver has read it', async () => {
      online(false);
      const saved = await submit(await signed());
      backend.deliveryAnswers = [{ result: 'rejected', code: 'deliveryInvalid' }];
      online(true);
      await sync();
      await refresh();
      expect(await local()).toHaveLength(1);
      await TestBed.inject(SyncEngine).dismiss(`op-${saved.id}`);
      await refresh();
      expect(await local()).toEqual([]);
    });

    it('does not lose a delivery recorded while the list was being read', async () => {
      backend.duringDeliveries = async () => {
        backend.duringDeliveries = async () => undefined;
        await submit();
        await sync();
      };
      await refresh();
      expect(await local()).toHaveLength(1);
    });

    it('keeps an unsent delivery with its files through a sign-out, for its own driver', async () => {
      online(false);
      await submit(await signed());
      const session = TestBed.inject(AppSessionService);
      await session.signOut();
      expect(photos().files.size).toBe(2);

      online(true);
      backend.profileAnswer = { ...PROFILE, driver: { ...PROFILE.driver, id: 'drv-2' } };
      backend.tripsAnswer = [];
      await signIn();
      await sync();
      expect(backend.deliveriesSent).toEqual([]);
      expect(await TestBed.inject(DeliveryService).listForTrip('trip-1')).toEqual([]);
      await session.signOut();

      backend.profileAnswer = PROFILE;
      backend.tripsAnswer = [arrived()];
      await signIn();
      await sync();
      expect(officeProof().receivedFiles).toHaveLength(2);
    });

    it('leaves no delivery, signature or photo behind once access is taken away', async () => {
      online(false);
      await submit(await signed());
      online(true);
      backend.profileAnswer = new BackendError('noDriverAccess');
      later();
      await TestBed.inject(DriverContextService).load();
      expect(await local()).toEqual([]);
      expect(photos().files.size).toBe(0);
    });
  });

  describe('inspections and incidents', () => {
    const accepted = (patch: Partial<RemoteTrip> = {}) =>
      remoteTrip({ status: 'planned', actualDeparture: null, driverStep: 'accepted', ...patch });
    const trip = () => TestBed.inject(TripStore).byId('trip-1')!;
    const queue = () => TestBed.inject(SyncQueueService);
    const db = () => TestBed.inject(LocalDatabase);
    const photos = () => TestBed.inject(AttachmentStore) as MemoryAttachmentStore;
    const photo = () => photos().save(new Blob(['photo'], { type: 'image/jpeg' }), 'photo');
    const workflow = () => TestBed.inject(TripWorkflowService);
    const inspections = () => TestBed.inject(InspectionService);
    const incidents = () => TestBed.inject(IncidentService).incidents();
    const online = (value: boolean) => TestBed.inject(ConnectivityService).deviceOnline.set(value);
    const refresh = async () => {
      later();
      await Promise.all([TestBed.inject(TripStore).load(), TestBed.inject(IncidentService).load()]);
    };
    const report = (patch: Partial<IncidentInput> = {}) =>
      TestBed.inject(IncidentService).report({
        tripId: 'trip-1',
        vehicleId: 'veh-1',
        type: 'breakdown',
        severity: 'high',
        description: 'The engine lost power on the climb.',
        immediateAction: 'Triangle placed',
        occurredAt: fixedClock().nowIso(),
        locationNote: 'Near Inchope',
        photos: [],
        stopsTrip: true,
        assistantUsed: false,
        ...patch,
      });
    /** Fills in the checklist; `failing` is the code of an item that does not pass. */
    const inspect = async (failing: string | null = null) => {
      const draft = await inspections().openDraft(trip());
      const shot = failing ? await photo() : null;
      return inspections().submit({
        ...draft,
        odometerKm: 120_100,
        items: draft.items.map((item) =>
          item.code === failing
            ? { ...item, result: 'fail' as const, notes: 'Leaking', photos: shot ? [shot] : [] }
            : { ...item, result: 'pass' as const },
        ),
      });
    };
    const criticalItem = async () =>
      (await inspections().openDraft(trip())).items.find((item) => item.safetyCritical)!.code;

    beforeEach(async () => {
      useTranslations('en');
      backend.tripsAnswer = [accepted()];
      online(true);
      await signIn();
    });

    it('records a breakdown without coverage; the step goes first, then the report and its photos', async () => {
      backend.tripsAnswer = [remoteTrip()];
      await refresh();
      online(false);
      const saved = await report({ photos: [await photo(), await photo()] });
      expect(trip()).toMatchObject({ status: 'incidentReported', resumeStatus: 'inTransit' });
      expect(backend.calls).toEqual([]);

      backend.uploadFailures = 1;
      online(true);
      await sync();
      expect(queue().openOperations()).toHaveLength(1);
      await sync();
      expect(backend.calls).toEqual([
        'trip:incident',
        'incident:breakdown',
        'upload',
        'incident:breakdown',
        'upload',
        'confirm:incidents',
        'upload',
        'confirm:incidents',
      ]);
      expect(backend.operations[0].note).toBe('Breakdown — The engine lost power on the climb.');
      expect(queue().openOperations()).toEqual([]);
      const id = saved.id.slice(4);
      const stored = backend.reports.incidents.get(id)!;
      expect(stored).toMatchObject({ tripId: 'trip-1', vehicleId: 'veh-1', stopsTrip: true, location: 'Near Inchope' });
      expect(stored.receivedFiles).toEqual(stored.photoFileNames);
      expect([...backend.files.keys()].every((path) => path.startsWith(`org-1/incidents/${id}/photo-`))).toBe(true);

      // The office answers; the photos are still shown from the phone.
      stored.status = 'acknowledged';
      stored.response = 'A mechanic is on the way.';
      backend.tripsAnswer = [remoteTrip({ status: 'delayed', block: 'incident' })];
      await refresh();
      expect(incidents()).toHaveLength(1);
      expect(incidents()[0].photos.map((file) => file.storage)).not.toContain('remote');
      const page = TestBed.createComponent(IncidentDetailPage);
      page.componentRef.setInput('incidentId', saved.id);
      page.detectChanges();
      expect(page.nativeElement.textContent).toContain('Acknowledged');
      expect(page.nativeElement.textContent).toContain('A mechanic is on the way.');

      await workflow().perform('trip-1', 'resume');
      expect(trip().status).toBe('inTransit');
    });

    it('sends an incident that does not stop the truck without a step of the trip', async () => {
      backend.tripsAnswer = [remoteTrip()];
      await refresh();
      online(false);
      await report({ type: 'roadObstruction', stopsTrip: false });
      online(true);
      await sync();
      expect(backend.calls).toEqual(['incident:roadObstruction']);
      expect(queue().openOperations()).toEqual([]);
      expect(trip().status).toBe('inTransit');
    });

    it('goes back to the road after an incident during a delay', async () => {
      backend.tripsAnswer = [remoteTrip({ status: 'delayed' })];
      await refresh();
      await report();
      await workflow().perform('trip-1', 'resume');
      expect(trip().status).toBe('inTransit');
    });

    it('asks for the inspection the company requires before the trip is ready', async () => {
      backend.tripsAnswer = [accepted({ inspectionRequired: true })];
      await refresh();
      await expect(workflow().perform('trip-1', 'markReady')).rejects.toThrow();
      online(false);
      await inspect();
      await workflow().perform('trip-1', 'markReady');
      expect(trip().status).toBe('readyToDepart');
      online(true);
      await sync();
      expect(queue().openOperations()).toEqual([]);
      const [sent] = backend.reports.inspections.values();
      expect(sent).toMatchObject({ tripId: 'trip-1', vehicleId: 'veh-1', odometerKm: 120_100, hasSafetyCriticalFailure: false });
      expect(sent.items.length).toBeGreaterThan(5);
    });

    it('holds the trip after a safety-critical failure until a later inspection passes', async () => {
      online(false);
      const { inspection, incidentId } = await inspect(await criticalItem());
      expect(trip().status).toBe('inspectionRequired');
      online(true);
      await sync();
      expect(backend.calls).toEqual([
        'trip:inspection_failed',
        'incident:safetyIssue',
        'inspection',
        'upload',
        'confirm:inspections',
      ]);
      const incident = backend.reports.incidents.get(incidentId!.slice(4))!;
      // The photo is with the inspection, once.
      expect(incident).toMatchObject({ inspectionId: inspection.id.slice(5), photoFileNames: [] });
      expect(incident.description).toContain('Leaking');
      expect(backend.reports.inspections.get(inspection.id.slice(5))!.incidentId).toBe(incident.id);

      // The same after reading it all again, on this or on another phone.
      await db().clear(['inspections', 'incidents']);
      backend.tripsAnswer = [accepted({ block: 'inspection' })];
      await refresh();
      expect(trip().status).toBe('inspectionRequired');
      await expect(workflow().perform('trip-1', 'markReady')).rejects.toThrow();
      const [copy] = await db().getAll('inspections');
      expect(copy).toMatchObject({ id: inspection.id, incidentId, hasSafetyCriticalFailure: true });
      expect(copy.items.flatMap((item) => item.photos)).toMatchObject([{ storage: 'remote' }]);

      fixedClock().advance(60_000);
      await inspect();
      await workflow().perform('trip-1', 'markReady');
      expect(trip().status).toBe('readyToDepart');
    });

    it('does not lose an inspection started, or submitted, while the list was being read', async () => {
      backend.duringInspections = async () => {
        backend.duringInspections = async () => undefined;
        await inspect();
        await sync();
      };
      await refresh();
      expect(await db().getAll('inspections')).toHaveLength(1);

      const draft = await inspections().openDraft(trip());
      await refresh();
      expect(await TestBed.inject(InspectionRepository).getById(draft.id)).toMatchObject({ status: 'draft' });
    });

    it('says when the office did not accept a report, and what to do', async () => {
      backend.incidentAnswers = [{ result: 'rejected', code: 'incidentInvalid' }];
      online(false);
      const saved = await report({ stopsTrip: false });
      online(true);
      await sync();
      await refresh();
      expect(incidents()).toHaveLength(1);
      const center = TestBed.createComponent(SyncCenterPage);
      await center.whenStable();
      expect(center.nativeElement.textContent).toContain('Incident · Breakdown');
      expect(center.nativeElement.textContent).toContain('The incident report was not accepted.');
      expect(center.nativeElement.textContent).toContain('tell them what you reported');
      await TestBed.inject(SyncEngine).dismiss(`op-${saved.id}`);
      await refresh();
      expect(incidents()).toEqual([]);
    });

    it('keeps unsent reports and a started inspection with their photos through a sign-out', async () => {
      online(false);
      await report({ photos: [await photo()], stopsTrip: false });
      const draft = await inspections().openDraft(trip());
      await inspections().saveDraft({ ...draft, items: [{ ...draft.items[0], photos: [await photo()] }, ...draft.items.slice(1)] });
      const session = TestBed.inject(AppSessionService);
      await session.signOut();
      expect(photos().files.size).toBe(2);

      online(true);
      backend.profileAnswer = { ...PROFILE, driver: { ...PROFILE.driver, id: 'drv-2' } };
      backend.tripsAnswer = [];
      await signIn();
      await sync();
      expect(incidents()).toEqual([]);
      expect(backend.reports.incidents.size).toBe(0);
      await session.signOut();

      backend.profileAnswer = PROFILE;
      backend.tripsAnswer = [accepted()];
      await signIn();
      await sync();
      expect([...backend.reports.incidents.values()][0].receivedFiles).toHaveLength(1);
      expect((await inspections().openDraft(trip())).id).toBe(draft.id);
    });

    it('leaves no report, inspection or photo behind once access is taken away', async () => {
      online(false);
      await report({ photos: [await photo()], stopsTrip: false });
      await inspections().openDraft(trip());
      online(true);
      backend.profileAnswer = new BackendError('noDriverAccess');
      later();
      await TestBed.inject(DriverContextService).load();
      expect(await db().getAll('incidents')).toEqual([]);
      expect(await db().getAll('inspections')).toEqual([]);
      expect(photos().files.size).toBe(0);
    });
  });

  describe('location sharing', () => {
    const sharing = () => TestBed.inject(TripLocationService);
    const queue = () => TestBed.inject(SyncQueueService);
    const online = (value: boolean) => TestBed.inject(ConnectivityService).deviceOnline.set(value);
    /** Five minutes later on the road. */
    const drive = async (fix: Partial<GpsPosition> = {}) => {
      fixedClock().advance(5 * 60_000);
      const before = sharing().recordedCount();
      fakeLocation().emit(gpsFix({ fixedAt: fixedClock().nowIso(), ...fix }));
      await vi.waitFor(() => expect(sharing().recordedCount()).toBe(before + 1));
    };
    const positionsHere = async () => [
      ...queue().operations().filter((op) => op.entityType === 'position'),
      ...(await TestBed.inject(LocalDatabase).getAll('positions')),
    ];

    beforeEach(async () => {
      useTranslations('en');
      online(true);
      await signIn();
    });

    it('sends where the driver is, and does not remember it', async () => {
      expect(await sharing().startTracking('trip-1')).toBe(true);
      await drive({ latitude: -19.2, longitude: 33.9, accuracyMeters: 14, speedMps: 20, headingDegrees: 90 });
      await sync();
      expect(backend.positions).toHaveLength(1);
      expect(backend.positions[0]).toMatchObject({ tripId: 'trip-1', latitude: -19.2, longitude: 33.9, accuracyM: 14, speedKmh: 72, headingDeg: 90 });
      expect(backend.positions[0].id).toMatch(/^[0-9a-f]{8}-/);
      expect(await positionsHere()).toEqual([]);
    });

    it('keeps them without a connection, shows how many wait, and sends them in order', async () => {
      await sharing().startTracking('trip-1');
      online(false);
      await drive({ latitude: -19.1 });
      await drive({ latitude: -19.2 });
      const center = TestBed.createComponent(SyncCenterPage);
      center.detectChanges();
      const text = (center.nativeElement as HTMLElement).textContent;
      expect(text).toContain('2 GPS position(s) waiting');
      expect(text).not.toContain('Everything has been sent');
      expect((center.nativeElement as HTMLElement).querySelectorAll('article')).toHaveLength(0);

      online(true);
      backend.positionAnswers = [new BackendError('unavailable')];
      await sync();
      await sync();
      expect(backend.positions.map(({ latitude }) => latitude).sort()).toEqual([-19.1, -19.2]);
      expect(await positionsHere()).toEqual([]);
    });

    it('waits for the departure: the server keeps no position of a trip that has not left', async () => {
      backend.tripsAnswer = [remoteTrip({ status: 'preparing', driverStep: 'ready_to_depart', actualDeparture: null })];
      later();
      await TestBed.inject(TripStore).load();
      expect(await sharing().startTracking('trip-1')).toBe(false);

      online(false);
      await TestBed.inject(TripWorkflowService).perform('trip-1', 'depart');
      expect(await sharing().startTracking('trip-1')).toBe(true);
      await drive();
      backend.calls.length = 0;
      backend.operationAnswers = [new BackendError('unavailable')];
      online(true);
      await sync();
      expect(backend.calls).not.toContain('position');
      await sync();
      expect(backend.calls.slice(-2)).toEqual(['trip:depart', 'position']);
    });

    it('does not bother the driver with a position the server does not want', async () => {
      await sharing().startTracking('trip-1');
      await drive();
      backend.positionAnswers = [{ result: 'rejected', code: 'invalidOperation' }];
      await sync();
      expect(await positionsHere()).toEqual([]);
      expect(TestBed.inject(NotificationCenter).notifications()).toEqual([]);
    });

    it('stops by itself on arrival, and when the trip is given to someone else', async () => {
      await sharing().startTracking('trip-1');
      await TestBed.inject(TripWorkflowService).perform('trip-1', 'arrive');
      expect(sharing().isTracking()).toBe(false);
      expect(await sharing().startTracking('trip-1')).toBe(false);
      await sync();

      backend.tripsAnswer = [remoteTrip()];
      later();
      await TestBed.inject(TripStore).load();
      expect(await sharing().startTracking('trip-1')).toBe(true);
      backend.tripsAnswer = [];
      later();
      await TestBed.inject(TripStore).load();
      TestBed.tick();
      await vi.waitFor(() => expect(fakeLocation().watching()).toBe(false));
      expect(sharing().isTracking()).toBe(false);
    });

    it('goes on after the app was closed by the system, but not after signing out', async () => {
      const store = TestBed.inject(KeyValueStore);
      const recordedAt = fixedClock().now().getTime() - 60_000;
      await store.set('location.sharedTrip', { tripId: 'trip-1', lastRecordedAt: recordedAt });
      await sharing().resume();
      expect(sharing().isTracking()).toBe(false); // the permission was taken away: no question by itself
      fakeLocation().permission.set('granted');
      await sharing().resume();
      expect(sharing().trackedTripId()).toBe('trip-1');
      // A minute after the last one: closing and opening the app does not make them more frequent.
      fakeLocation().emit(gpsFix());
      expect(queue().operations()).toEqual([]);
      expect(backend.positions).toEqual([]);
      await drive();
      await sync();
      expect(backend.positions).toHaveLength(1);

      await TestBed.inject(AppSessionService).signOut();
      expect(fakeLocation().watching()).toBe(false);
      await signIn();
      await sharing().resume();
      expect(sharing().isTracking()).toBe(false);
    });
  });

  describe('trip steps', () => {
    const planned = () => remoteTrip({ status: 'planned', actualDeparture: null });
    const store = () => TestBed.inject(TripStore);
    const status = () => store().byId('trip-1')?.status;
    const queue = () => TestBed.inject(SyncQueueService);
    const perform = (action: TripAction, input?: TripActionInput) =>
      TestBed.inject(TripWorkflowService).perform('trip-1', action, input);
    const online = (value: boolean) =>
      TestBed.inject(ConnectivityService).deviceOnline.set(value);
    const refresh = () => {
      later();
      return store().load();
    };

    beforeEach(async () => {
      useTranslations('en');
      backend.tripsAnswer = [planned()];
      online(true);
      await signIn();
    });

    it('records a whole trip without coverage and sends it in order', async () => {
      online(false);
      await perform('accept');
      await perform('markReady');
      await perform('depart');
      await perform('reportDelay', {
        reasonCode: 'borderQueue',
        note: 'two kilometres',
        expectedDelayMinutes: 45,
        locationNote: 'Machipanda',
      });
      await perform('resume');
      // The places on the route are not tapped one by one and do not hold the arrival back.
      await perform('arrive');
      await TestBed.inject(DeliveryService).submit(store().byId('trip-1')!, proof({ notes: 'Received by Rui' }));
      await perform('complete', { endOdometerKm: 120_300 });
      expect(status()).toBe('completed');
      expect(backend.operations).toEqual([]);

      online(true);
      await sync();
      expect(backend.operations.map((op) => op.action)).toEqual([
        'accept',
        'ready',
        'depart',
        'delay',
        'resume',
        'arrive',
        'deliver',
        'complete',
      ]);
      expect(backend.operations[3]).toMatchObject({
        tripId: 'trip-1',
        note: 'Border queue — two kilometres (expected delay: 45 min)',
        location: 'Machipanda',
      });
      expect(backend.operations[6].note).toBe('Received by Rui');
      expect(backend.operations[7].endOdometerKm).toBe(120_300);
      // The proof follows the steps: dispatch is waiting for those.
      expect(backend.calls.slice(-2)).toEqual(['trip:complete', 'delivery:full']);
      expect(queue().openOperations()).toEqual([]);
    });

    it('sends a step as soon as it is recorded', async () => {
      TestBed.inject(SyncEngine);
      await perform('accept');
      TestBed.tick();
      await vi.waitFor(() => expect(backend.operations).toHaveLength(1));
      await vi.waitFor(() => expect(queue().openOperations()).toEqual([]));
    });

    it('sends the reason of a driver who cannot take the trip', async () => {
      await perform('requestDecline', { reasonCode: 'driverUnwell', note: '' });
      await sync();
      expect(backend.operations[0]).toMatchObject({ action: 'decline', note: 'I am unwell' });
      expect(status()).toBe('assigned');
    });

    it('does not undo a step the server has not received yet', async () => {
      backend.operationAnswers = Array.from({ length: 5 }, () => new BackendError('unavailable'));
      await perform('accept');
      await sync();
      await refresh();
      expect(status()).toBe('accepted');
      expect(queue().pendingCount()).toBe(1);

      backend.operationAnswers = [];
      await sync();
      backend.tripsAnswer = [remoteTrip({ ...planned(), driverStep: 'accepted' })];
      await refresh();
      expect(status()).toBe('accepted');
      expect(queue().pendingCount()).toBe(0);
    });

    it('does not undo a step recorded and sent while the trips were being read', async () => {
      backend.duringTrips = async () => {
        backend.duringTrips = async () => undefined;
        await perform('accept');
        await sync();
      };
      await refresh();
      expect(status()).toBe('accepted');
    });

    it('shows the trip as dispatch has it when a step no longer fits', async () => {
      online(false);
      await perform('accept');
      await perform('markReady');
      const refused: RemoteOperationAnswer = { result: 'conflict', code: 'tripCancelled' };
      backend.operationAnswers = [refused, { ...refused }];
      backend.tripsAnswer = [remoteTrip({ ...planned(), status: 'cancelled' })];
      online(true);
      await sync();
      expect(backend.operations).toHaveLength(2);
      expect(status()).toBe('cancelled');
      expect(queue().attentionCount()).toBe(2);
      expect(queue().operations()[0].error?.code).toBe('tripCancelled');

      for (const operation of queue().operations()) {
        await TestBed.inject(SyncEngine).dismiss(operation.id);
      }
      expect(queue().attentionCount()).toBe(0);
      expect(await TestBed.inject(LocalDatabase).getAll('tripEvents')).toEqual([]);
    });

    it('offers on the trip screen only what dispatch receives, and follows dispatch', async () => {
      const page = TestBed.createComponent(TripDetailsPage);
      page.componentRef.setInput('tripId', 'trip-1');
      const element = page.nativeElement as HTMLElement;
      const text = () => element.textContent ?? '';
      const shows = (expected: string) =>
        vi.waitFor(() => {
          page.detectChanges();
          expect(text()).toContain(expected);
        });

      await shows('Accept trip');
      expect(text()).toContain('Trip expenses');
      expect(text()).toContain('Pre-trip inspection');
      expect(text()).not.toContain('Trip documents');

      // Dispatch records the departure while the page is open.
      backend.tripsAnswer = [remoteTrip()];
      await refresh();
      await shows('Arrived at destination');
      expect(text()).toContain('Report delay');
      expect(text()).toContain('Report incident');
      expect(text()).not.toContain('Arrived at stop');

      await perform('arrive');
      await shows('Confirm delivery');
      await TestBed.inject(DeliveryService).submit(store().byId('trip-1')!, proof());
      await shows('Enter the final odometer reading');
      expect(status()).toBe('delivered');
      expect(text()).toContain('Received by Rui Nhantumbo');
      expect(text()).not.toContain('Add proof of delivery');

      // The trip is given to someone else.
      await sync();
      backend.tripsAnswer = [];
      await refresh();
      await shows('Trip not found');
    });

    it('explains a refused step and lets the driver dismiss it', async () => {
      online(false);
      await perform('accept');
      backend.operationAnswers = [{ result: 'conflict', code: 'tripCancelled' }];
      online(true);
      await sync();

      const page = TestBed.createComponent(SyncCenterPage);
      page.detectChanges();
      const element = page.nativeElement as HTMLElement;
      expect(element.textContent).toContain('TR-0001 · Trip accepted');
      expect(element.textContent).toContain('Dispatch cancelled this trip.');
      expect(element.textContent).not.toContain('Send my version again');
      [...element.querySelectorAll('button')]
        .find((button) => button.textContent?.includes('Understood'))
        ?.click();
      await vi.waitFor(() => expect(queue().operations()).toEqual([]));
    });

    it('keeps unsent steps through a sign-out, for the driver who recorded them', async () => {
      online(false);
      await perform('accept');
      const session = TestBed.inject(AppSessionService);
      await session.signOut();
      const db = TestBed.inject(LocalDatabase);
      expect(await db.getAll('trips')).toEqual([]);
      expect(await db.getAll('syncQueue')).toHaveLength(1);

      online(true);
      backend.profileAnswer = { ...PROFILE, driver: { ...PROFILE.driver, id: 'drv-2' } };
      await signIn();
      await sync();
      expect(backend.operations).toEqual([]);
      expect(status()).toBe('assigned');
      await session.signOut();

      backend.profileAnswer = PROFILE;
      await signIn();
      expect(status()).toBe('accepted');
      await sync();
      expect(backend.operations.map((op) => op.action)).toEqual(['accept']);
    });

    it('keeps unsent steps when the login is lost and wipes them when access is taken away', async () => {
      online(false);
      await perform('accept');
      const db = TestBed.inject(LocalDatabase);
      online(true);
      backend.profileAnswer = new BackendError('loginExpired');
      backend.operationAnswers = Array.from({ length: 5 }, () => new BackendError('loginExpired'));
      later();
      await TestBed.inject(DriverContextService).load();
      expect(await db.getAll('drivers')).toEqual([]);
      expect(await db.getAll('syncQueue')).toHaveLength(1);

      backend.profileAnswer = new BackendError('noDriverAccess');
      later();
      await TestBed.inject(DriverContextService).load();
      expect(await db.getAll('syncQueue')).toEqual([]);
    });
  });
});
