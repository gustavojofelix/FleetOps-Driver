import { TestBed } from '@angular/core/testing';
import { SessionStore } from '../../core/auth/session-store';
import { ConnectivityService } from '../../core/services/connectivity.service';
import { LocalDatabase } from '../../core/storage/local-database';
import { AccessDeniedError, ConcurrencyError } from '../../shared/utils/errors';
import { provideTestEnvironment, signInAs } from '../../../testing/test-providers';
import { DocumentRepository } from '../repositories/document.repository';
import { ExpenseRepository } from '../repositories/expense.repository';
import { TripRepository } from '../repositories/trip.repository';
import { dayOffset, shiftFixtureDates } from './fixture-dates';
import { FixtureSeeder } from './fixture-seeder';

describe('mock repositories', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideTestEnvironment() });
    TestBed.inject(ConnectivityService).deviceOnline.set(false);
  });

  it('seeds fixtures once and keeps local changes on the next start', async () => {
    const seeder = TestBed.inject(FixtureSeeder);
    expect((await seeder.ensureSeeded()).seeded).toBe(true);
    await signInAs();
    const trips = TestBed.inject(TripRepository);
    const trip = (await trips.getById('trp-002'))!;
    await trips.save({ ...trip, status: 'accepted' }, trip.version);

    expect((await seeder.ensureSeeded()).seeded).toBe(false);
    expect((await trips.getById('trp-002'))!.status).toBe('accepted');
  });

  it('returns only the signed-in driver’s trips and hides other organisations', async () => {
    await signInAs('armando@pungwe.demo');
    const trips = TestBed.inject(TripRepository);
    const mine = await trips.listMine();
    expect(mine.length).toBe(7);
    expect(mine.every((trip) => trip.driverId === 'drv-001')).toBe(true);
    // Same organisation, different driver.
    expect(await trips.getById('trp-008')).toBeNull();
    // Different organisation.
    expect(await trips.getById('trp-012')).toBeNull();
  });

  it('refuses writes to records outside the session scope', async () => {
    await signInAs('faizal@lumbo.demo');
    const trips = TestBed.inject(TripRepository);
    const db = TestBed.inject(LocalDatabase);
    const foreign = (await db.get('trips', 'trp-001'))!;
    await expect(trips.save(foreign, foreign.version)).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it('detects concurrent modification instead of overwriting newer work', async () => {
    await signInAs();
    const expenses = TestBed.inject(ExpenseRepository);
    const original = (await expenses.getById('exp-003'))!;
    await expenses.save({ ...original, description: 'first' }, original.version);
    await expect(expenses.save({ ...original, description: 'stale' }, original.version)).rejects.toBeInstanceOf(ConcurrencyError);
    expect((await expenses.getById('exp-003'))!.description).toBe('first');
  });

  it('skips malformed local records without failing the whole list', async () => {
    await signInAs();
    const db = TestBed.inject(LocalDatabase);
    await db.put('expenses', { id: 'broken', organizationId: 'org-pungwe', driverId: 'drv-001' } as never);
    const list = await TestBed.inject(ExpenseRepository).listMine();
    expect(list.some((expense) => expense.id === 'broken')).toBe(false);
    expect(list.length).toBeGreaterThan(0);
  });

  it('keeps other drivers’ personal documents private', async () => {
    await signInAs('armando@pungwe.demo');
    const documents = await TestBed.inject(DocumentRepository).listRelevant();
    expect(documents.some((doc) => doc.ownerId === 'drv-002')).toBe(false);
    expect(documents.some((doc) => doc.ownerId === 'drv-001')).toBe(true);
  });

  it('requires a session for any read', async () => {
    await TestBed.inject(FixtureSeeder).ensureSeeded();
    TestBed.inject(SessionStore).session.set(null);
    await expect(TestBed.inject(TripRepository).listMine()).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it('reset discards local changes and restores fixtures', async () => {
    await signInAs();
    const trips = TestBed.inject(TripRepository);
    const trip = (await trips.getById('trp-002'))!;
    await trips.save({ ...trip, status: 'accepted' }, trip.version);
    await TestBed.inject(FixtureSeeder).reseed();
    expect((await trips.getById('trp-002'))!.status).toBe('assigned');
  });
});

describe('fixture date shifting', () => {
  it('moves dates by whole days and keeps the original offset', () => {
    expect(dayOffset('2026-10-25', '2026-10-28')).toBe(3);
    const shifted = shiftFixtureDates({ at: '2026-10-25T05:42:00+02:00', on: '2027-08-14', text: 'MZ-CL-0048213', n: 4 }, 3);
    expect(shifted).toEqual({ at: '2026-10-28T05:42:00+02:00', on: '2027-08-17', text: 'MZ-CL-0048213', n: 4 });
  });
});
