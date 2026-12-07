import { TestBed } from '@angular/core/testing';
import { ConnectivityService } from '../services/connectivity.service';
import { TripRepository } from '../../data-access/repositories/trip.repository';
import { ExpenseRepository } from '../../data-access/repositories/expense.repository';
import { VehicleRepository } from '../../data-access/repositories/vehicle.repository';
import { DEFAULT_APP_CONFIG } from '../config/app-config';
import { provideTestEnvironment, signInAs, useTranslations } from '../../../testing/test-providers';
import { AiAssistantService } from './ai-assistant.service';
import { detectExpenseAnomalies } from './expense-anomaly-rules';
import { MockAiProvider, tidy } from './mock-ai-provider';
import { AiProvider } from './ai-provider';

describe('assistive features', () => {
  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideTestEnvironment() });
    TestBed.inject(ConnectivityService).deviceOnline.set(false);
    useTranslations('en');
    await signInAs();
  });

  it('builds a trip briefing only from trip data and labels it as a local demo', async () => {
    const trip = (await TestBed.inject(TripRepository).getById('trp-002'))!;
    const briefing = await TestBed.inject(AiAssistantService).tripBriefing(trip);

    expect(briefing.provider).toBe('mock-local');
    expect(briefing.disclaimerKey).toBe('ai.disclaimer.briefing');
    const keys = briefing.sections.flatMap((section) => section.items.map((item) => item.key));
    expect(keys).toContain('ai.briefing.border');
    expect(keys).toContain('ai.briefing.inspectionOutstanding');
    // Every generated line maps to a known template: no free-form invented text.
    expect(keys.every((key) => key.startsWith('ai.briefing.'))).toBe(true);
    const instructions = briefing.sections.find((s) => s.titleKey === 'ai.briefing.sections.instructions')!;
    expect(instructions.items.map((item) => item.params['text'])).toEqual(trip.instructions);
  });

  it('flags a safety-critical inspection failure in the briefing', async () => {
    await signInAs('celeste@pungwe.demo');
    const trip = (await TestBed.inject(TripRepository).getById('trp-008'))!;
    const briefing = await TestBed.inject(AiAssistantService).tripBriefing(trip);
    expect(briefing.sections.flatMap((s) => s.items).some((item) => item.key === 'ai.briefing.inspectionSafetyFailure' && item.tone === 'danger')).toBe(true);
  });

  it('tidies an incident description without changing the words and suggests type and severity', async () => {
    const provider = TestBed.inject(AiProvider) as MockAiProvider;
    const draft = await provider.draftIncidentReport({
      text: '  furo no pneu traseiro   perto de inchope. camião parado ',
      tripReference: 'FO-1',
      vehicleRegistration: 'AEB',
      hasLocation: false,
      immediateAction: '',
      photoCount: 0,
    });
    expect(draft.description).toBe('Furo no pneu traseiro perto de inchope. Camião parado.');
    expect(draft.suggestedType).toBe('breakdown');
    expect(draft.suggestedSeverity).toBe('medium');
    expect(draft.missingInformation.map((m) => m.key)).toEqual(expect.arrayContaining(['ai.incident.missing.location', 'ai.incident.missing.immediateAction', 'ai.incident.missing.photos']));
    expect(draft.disclaimerKey).toBe('ai.disclaimer.incident');
  });

  it('raises severity to critical when injuries or fire are mentioned', async () => {
    const draft = await TestBed.inject(AiProvider).draftIncidentReport({
      text: 'Accident with another truck, one person injured',
      tripReference: null,
      vehicleRegistration: null,
      hasLocation: true,
      immediateAction: 'Called police',
      photoCount: 1,
    });
    expect(draft.suggestedType).toBe('accident');
    expect(draft.suggestedSeverity).toBe('critical');
  });

  it('returns no suggestion rather than guessing when nothing matches', async () => {
    const draft = await TestBed.inject(AiProvider).draftIncidentReport({ text: 'Something happened here today', tripReference: null, vehicleRegistration: null, hasLocation: true, immediateAction: 'x', photoCount: 0 });
    expect(draft.suggestedType).toBeNull();
    expect(draft.suggestedSeverity).toBeNull();
  });

  it('flags potential expense anomalies with fixed rules', async () => {
    const expenses = await TestBed.inject(ExpenseRepository).listMine();
    const trips = await TestBed.inject(TripRepository).listMine();
    const vehicles = await TestBed.inject(VehicleRepository).listVehicles();
    const hints = detectExpenseAnomalies(expenses, trips, vehicles, DEFAULT_APP_CONFIG.anomalies);
    const codes = (id: string) => hints.filter((hint) => hint.expenseId === id).map((hint) => hint.code);

    expect(codes('exp-013')).toContain('possibleDuplicate');
    expect(codes('exp-007')).toContain('fuelPriceHigh');
    expect(codes('exp-002')).not.toContain('possibleDuplicate');
  });

  it('flags a missing odometer and never compares different currencies', () => {
    const base = { organizationId: 'o', driverId: 'd', vehicleId: 'v', tripId: null, category: 'fuel' as const, transactionDate: '2026-10-01T08:00:00Z', supplier: 'S', description: '', receipt: null, status: 'submitted' as const, rejectionReason: null, submittedAt: null, reviewedAt: null, reviewIsDemo: false, createdAt: '', updatedAt: '', version: 1 };
    const mzn = (id: string, price: number) => ({ ...base, id, amount: { amountMinor: price * 100 * 100, currency: 'MZN' as const }, odometerKm: 1, fuel: { litres: 100, pricePerLitre: { amountMinor: price * 100, currency: 'MZN' as const }, station: 'S' }, transactionDate: `2026-10-0${id.length}T08:00:00Z` });
    const usd = { ...base, id: 'u', amount: { amountMinor: 16_200, currency: 'USD' as const }, odometerKm: null, fuel: { litres: 100, pricePerLitre: { amountMinor: 162, currency: 'USD' as const }, station: 'S' } };
    const hints = detectExpenseAnomalies([mzn('a', 88), mzn('bb', 89), mzn('ccc', 90), usd], [], [], DEFAULT_APP_CONFIG.anomalies);
    const usdCodes = hints.filter((h) => h.expenseId === 'u').map((h) => h.code);
    expect(usdCodes).toContain('missingOdometer');
    // The MZN prices are never used as a reference for a USD purchase.
    expect(usdCodes).not.toContain('fuelPriceHigh');
  });

  it('tidy() only normalises whitespace, capitalisation and final punctuation', () => {
    expect(tidy('  pneu   furado ')).toBe('Pneu furado.');
    expect(tidy('Já parado!')).toBe('Já parado!');
  });
});
