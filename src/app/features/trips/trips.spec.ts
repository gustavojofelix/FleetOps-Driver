import { TestBed } from '@angular/core/testing';
import { ConnectivityService } from '../../core/services/connectivity.service';
import { buttonByText, setInputValue, settle, text } from '../../../testing/dom';
import { provideTestEnvironment, signInAs, useTranslations } from '../../../testing/test-providers';
import { TripDetailsPage } from './trip-details-page/trip-details-page';
import { TripListPage } from './trip-list-page/trip-list-page';

describe('trips feature', () => {
  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [TripListPage, TripDetailsPage], providers: provideTestEnvironment() });
    TestBed.inject(ConnectivityService).deviceOnline.set(false);
    useTranslations('en');
    await signInAs();
  });

  it('filters by active, upcoming and completed and searches by destination', async () => {
    const fixture = TestBed.createComponent(TripListPage);
    await settle(fixture);
    const cards = () => (fixture.nativeElement as HTMLElement).querySelectorAll('app-trip-card').length;

    expect(text(fixture)).toContain('FO-2026-0412');
    expect(cards()).toBe(1);

    buttonByText(fixture, 'Upcoming').click();
    await settle(fixture);
    expect(cards()).toBe(2);
    expect(text(fixture)).toContain('FO-2026-0418');

    buttonByText(fixture, 'Completed').click();
    await settle(fixture);
    expect(cards()).toBe(4);

    buttonByText(fixture, 'Upcoming').click();
    setInputValue((fixture.nativeElement as HTMLElement).querySelector('#trip-search') as HTMLInputElement, 'harare');
    await settle(fixture);
    expect(cards()).toBe(1);
    expect(text(fixture)).toContain('FO-2026-0418');

    setInputValue((fixture.nativeElement as HTMLElement).querySelector('#trip-search') as HTMLInputElement, 'nowhere');
    await settle(fixture);
    expect(text(fixture)).toContain('No trips match your search.');
  });

  it('shows trip details and explains why arrival is blocked', async () => {
    const fixture = TestBed.createComponent(TripDetailsPage);
    fixture.componentRef.setInput('tripId', 'trp-001');
    await settle(fixture, 6);
    const content = text(fixture);
    expect(content).toContain('FO-2026-0412');
    expect(content).toContain('Mineração Zambeze');
    expect(content).toContain('MSKU 482193-0');
    expect(content).toContain('Porto da Beira — Terminal de Contentores');
    expect(content).toContain('Arrived at destination');
    expect(content).toContain('Record arrival or skip the remaining stops first.');
    expect(content).toContain('Arrived here');
    expect(content).toContain('Inspection submitted');
  });

  it('reports a trip that does not belong to the driver as not found', async () => {
    const fixture = TestBed.createComponent(TripDetailsPage);
    fixture.componentRef.setInput('tripId', 'trp-012');
    await settle(fixture);
    expect(text(fixture)).toContain('Trip not found');
  });
});
