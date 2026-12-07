import { TestBed } from '@angular/core/testing';
import { ConnectivityService } from '../services/connectivity.service';
import { TripRepository } from '../../data-access/repositories/trip.repository';
import { SyncQueueService } from '../sync/sync-queue.service';
import { fakeLocation, fixedClock, provideTestEnvironment, signInAs } from '../../../testing/test-providers';
import { gpsFix } from '../../../testing/fakes';
import { mapLocationError } from './capacitor-location.service';
import { TripLocationService } from './trip-location.service';

describe('location error mapping', () => {
  it('maps browser and native errors to explicit codes', () => {
    expect(mapLocationError({ code: 1, message: 'User denied Geolocation' })).toBe('permissionDenied');
    expect(mapLocationError({ code: 2 })).toBe('unavailable');
    expect(mapLocationError({ code: 3 })).toBe('timeout');
    expect(mapLocationError(new Error('Location services are disabled'))).toBe('unavailable');
    expect(mapLocationError(new Error('Not implemented on web.'))).toBe('unsupported');
    expect(mapLocationError(new Error('Timeout expired'))).toBe('timeout');
    expect(mapLocationError('???')).toBe('unknown');
  });
});

describe('TripLocationService', () => {
  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideTestEnvironment() });
    TestBed.inject(ConnectivityService).deviceOnline.set(false);
    await signInAs();
  });

  it('uses a real fix only when permission is already granted', async () => {
    const location = fakeLocation();
    location.permission.set('granted');
    location.nextResult = { ok: true, position: gpsFix() };
    const evidence = await TestBed.inject(TripLocationService).captureForEvent('Portão 4');
    expect(evidence).toMatchObject({ source: 'device', description: 'Portão 4' });
  });

  it('never fabricates coordinates: falls back to the manual description or none', async () => {
    const location = fakeLocation();
    const service = TestBed.inject(TripLocationService);

    location.permission.set('denied');
    expect(await service.captureForEvent('EN6 km 120')).toEqual({ source: 'manual', description: 'EN6 km 120' });

    location.permission.set('granted');
    location.fail('timeout');
    expect(await service.captureForEvent('')).toEqual({ source: 'none' });
  });

  it('does not start tracking without permission', async () => {
    fakeLocation().nextPermission = 'denied';
    expect(await TestBed.inject(TripLocationService).startTracking('trp-001')).toBe(false);
    expect(TestBed.inject(TripLocationService).isTracking()).toBe(false);
  });

  it('stores throttled positions for the tracked trip and queues them for sync, then stops cleanly', async () => {
    const location = fakeLocation();
    const service = TestBed.inject(TripLocationService);
    expect(await service.startTracking('trp-001')).toBe(true);

    location.emit(gpsFix());
    location.emit(gpsFix()); // within the throttle window: ignored
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 10));
    fixedClock().advance(6 * 60_000);
    location.emit(gpsFix({ latitude: -19.5 }));
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(await TestBed.inject(TripRepository).listPositions('trp-001')).toHaveLength(2);
    expect(TestBed.inject(SyncQueueService).operations().filter((op) => op.entityType === 'position')).toHaveLength(2);

    await service.stopTracking();
    expect(location.watching()).toBe(false);
    expect(service.trackedTripId()).toBeNull();
  });
});
