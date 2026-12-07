import { TestBed } from '@angular/core/testing';
import { ConnectivityService } from '../../../core/services/connectivity.service';
import { TripStore } from '../../../core/services/trip-store.service';
import { LocalDatabase } from '../../../core/storage/local-database';
import { settle, text } from '../../../../testing/dom';
import { provideTestEnvironment, signInAs, useTranslations } from '../../../../testing/test-providers';
import { HomePage } from './home-page';

describe('HomePage', () => {
  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [HomePage], providers: provideTestEnvironment() });
    TestBed.inject(ConnectivityService).deviceOnline.set(false);
    useTranslations('en');
    await signInAs();
  });

  it('prioritises the active trip and shows the next stop', async () => {
    const fixture = TestBed.createComponent(HomePage);
    await settle(fixture);
    const content = text(fixture);
    expect(content).toContain('Good afternoon, Armando');
    expect(content).toContain('Current trip');
    expect(content).toContain('FO-2026-0412');
    expect(content).toContain('Paragem de descanso de Catandica');
    expect(content).toContain('Open current trip');
    expect(content).toContain('No connection');
  });

  it('shows the next assigned trip and its inspection reminder when nothing is active', async () => {
    const db = TestBed.inject(LocalDatabase);
    const active = (await db.get('trips', 'trp-001'))!;
    await db.put('trips', { ...active, status: 'completed' });
    await TestBed.inject(TripStore).load();

    const fixture = TestBed.createComponent(HomePage);
    await settle(fixture);
    const content = text(fixture);
    expect(content).toContain('Next trip');
    expect(content).toContain('FO-2026-0418');
    expect(content).toContain('Pre-trip inspection required');
  });

  it('shows a useful empty state when no trips are assigned', async () => {
    TestBed.inject(TripStore).trips.set([]);
    const fixture = TestBed.createComponent(HomePage);
    await settle(fixture);
    expect(text(fixture)).toContain('No trips assigned');
  });
});
