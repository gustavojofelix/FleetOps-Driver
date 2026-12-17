import { Injectable } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BACKEND_FEATURES } from '../../core/config/app-config';
import { ExpenseDraftInput, ExpenseService } from '../../core/domain/expense.service';
import { TripAction } from '../../core/domain/trip-state-machine';
import { TripActionInput, TripWorkflowService } from '../../core/domain/trip-workflow.service';
import { DialogService } from '../../core/services/dialog.service';
import { SyncEngine } from '../../core/sync/sync-engine.service';
import { SyncQueueService } from '../../core/sync/sync-queue.service';
import { SessionService } from '../../core/auth/session.service';
import { SessionStore } from '../../core/auth/session-store';
import { AppSessionService } from '../../core/services/app-session.service';
import { ConnectivityService } from '../../core/services/connectivity.service';
import { DriverContextService } from '../../core/services/driver-context.service';
import { TripStore } from '../../core/services/trip-store.service';
import { AttachmentStore } from '../../core/storage/attachment-store';
import { LocalDatabase } from '../../core/storage/local-database';
import { ExpenseDetailPage } from '../../features/expenses/expense-detail-page/expense-detail-page';
import { MemoryAttachmentStore } from '../../../testing/fakes';
import { fixedClock, provideTestEnvironment, useTranslations } from '../../../testing/test-providers';
import { SyncCenterPage } from '../../features/sync/sync-center-page/sync-center-page';
import { TripDetailsPage } from '../../features/trips/trip-details-page/trip-details-page';
import { provideSupabaseDataAccess } from '../providers';
import {
  BackendError,
  DriverBackend,
  RemoteExpense,
  RemoteExpenseAnswer,
  RemoteExpenseSubmission,
  RemoteOperation,
  RemoteOperationAnswer,
  RemoteProfile,
  RemoteTrip,
  RemoteVehicle,
} from './driver-backend';
import { isValidPin, loginAlias, loginPhone } from './login-alias';
import { mapExpense, mapTrip, mapTripStatus } from './remote-mapping';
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
          },
        }),
        provideSupabaseDataAccess(),
        { provide: DriverBackend, useClass: FakeBackend },
      ],
    });
    backend = TestBed.inject(DriverBackend) as FakeBackend;
  });

  const signIn = (phone = '84 123 4567', pin = '493027') =>
    TestBed.inject(AppSessionService).signIn(phone, pin);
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
    const sync = () => TestBed.inject(SyncEngine).syncNow({ manual: true });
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

  describe('trip steps', () => {
    const planned = () => remoteTrip({ status: 'planned', actualDeparture: null });
    const store = () => TestBed.inject(TripStore);
    const status = () => store().byId('trip-1')?.status;
    const queue = () => TestBed.inject(SyncQueueService);
    const perform = (action: TripAction, input?: TripActionInput) =>
      TestBed.inject(TripWorkflowService).perform('trip-1', action, input);
    const online = (value: boolean) =>
      TestBed.inject(ConnectivityService).deviceOnline.set(value);
    const sync = () => TestBed.inject(SyncEngine).syncNow({ manual: true });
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
      await perform('confirmDelivery', { note: 'Received by Rui' });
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
      expect(text()).toContain('cannot be recorded in the app yet');
      expect(text()).toContain('Trip expenses');
      expect(text()).not.toContain('Pre-trip inspection');

      // Dispatch records the departure while the page is open.
      backend.tripsAnswer = [remoteTrip()];
      await refresh();
      await shows('Arrived at destination');
      expect(text()).toContain('Report delay');
      expect(text()).not.toContain('Report incident');
      expect(text()).not.toContain('Arrived at stop');

      // Without proof of delivery a question is enough to confirm it.
      await perform('arrive');
      await shows('Confirm delivery');
      vi.spyOn(TestBed.inject(DialogService), 'open').mockResolvedValue({
        confirmed: true,
        choice: null,
        note: 'Rui',
      });
      [...element.querySelectorAll('button')]
        .find((button) => button.textContent?.includes('Confirm delivery'))
        ?.click();
      await shows('Enter the final odometer reading');
      expect(status()).toBe('delivered');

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
