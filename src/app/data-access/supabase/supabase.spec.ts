import { Injectable } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SessionService } from '../../core/auth/session.service';
import { SessionStore } from '../../core/auth/session-store';
import { AppSessionService } from '../../core/services/app-session.service';
import { ConnectivityService } from '../../core/services/connectivity.service';
import { DriverContextService } from '../../core/services/driver-context.service';
import { TripStore } from '../../core/services/trip-store.service';
import { LocalDatabase } from '../../core/storage/local-database';
import { fixedClock, provideTestEnvironment } from '../../../testing/test-providers';
import { provideSupabaseDataAccess } from '../providers';
import {
  BackendError,
  DriverBackend,
  RemoteProfile,
  RemoteTrip,
  RemoteVehicle,
} from './driver-backend';
import { isValidPin, loginAlias, loginPhone } from './login-alias';
import { mapTrip, mapTripStatus } from './remote-mapping';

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
    return answer(this.tripsAnswer);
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
    expect(
      ['planned', 'preparing', 'in_transit', 'delayed', 'delivered', 'completed', 'cancelled'].map(
        mapTripStatus,
      ),
    ).toEqual([
      'assigned',
      'accepted',
      'inTransit',
      'delayed',
      'delivered',
      'completed',
      'cancelled',
    ]);
    expect(mapTripStatus('something_new')).toBe('assigned');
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

describe('driver app on the backend', () => {
  let backend: FakeBackend;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        ...provideTestEnvironment({
          demoMode: false,
          readOnly: true,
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
});
