import { TestBed } from '@angular/core/testing';
import { DeliveryService } from './core/domain/delivery.service';
import { ExpenseService } from './core/domain/expense.service';
import { InspectionService } from './core/domain/inspection.service';
import { TripWorkflowService } from './core/domain/trip-workflow.service';
import { TranslationService } from './core/i18n/translation.service';
import { AttachmentRef } from './core/models/attachment-ref';
import { AppBootstrap } from './core/services/app-bootstrap.service';
import { AppSessionService } from './core/services/app-session.service';
import { ConnectivityService } from './core/services/connectivity.service';
import { DemoSettingsService } from './core/services/demo-settings.service';
import { NotificationCenter } from './core/services/notification-center.service';
import { ThemeService } from './core/services/theme.service';
import { TripStore } from './core/services/trip-store.service';
import { KeyValueStore, MemoryKeyValueStore } from './core/storage/key-value-store';
import { SyncEngine } from './core/sync/sync-engine.service';
import { SyncQueueService } from './core/sync/sync-queue.service';
import { TripRepository } from './data-access/repositories/trip.repository';
import { DomainRuleError } from './shared/utils/errors';
import { provideTestEnvironment, signInAs, useTranslations } from '../testing/test-providers';

const signature: AttachmentRef = { id: 'sig-int', kind: 'signature', mimeType: 'image/png', sizeBytes: 900, createdAt: '', storage: 'indexeddb', path: null };

function configure(store = new MemoryKeyValueStore()): MemoryKeyValueStore {
  TestBed.configureTestingModule({ providers: [...provideTestEnvironment(), { provide: KeyValueStore, useValue: store }] });
  return store;
}

async function passInspection(tripId: string): Promise<void> {
  const trip = (await TestBed.inject(TripRepository).getById(tripId))!;
  const inspections = TestBed.inject(InspectionService);
  const draft = await inspections.openDraft(trip);
  await inspections.submit({ ...draft, odometerKm: 412_900, items: draft.items.map((item) => ({ ...item, result: 'pass' })) });
}

describe('integration: session', () => {
  it('signs in, restores the session after a restart and signs out', async () => {
    const store = configure();
    await signInAs();
    expect(TestBed.inject(TripStore).activeTrip()?.reference).toBe('FO-2026-0412');

    // Simulated restart: new injector, same device storage (preferences + IndexedDB).
    TestBed.resetTestingModule();
    configure(store);
    expect(await TestBed.inject(AppSessionService).restore()).toBe(true);
    expect(TestBed.inject(TripStore).trips().length).toBe(7);

    await TestBed.inject(AppSessionService).signOut();
    expect(await store.get('session')).toBeNull();
    expect(TestBed.inject(TripStore).trips()).toEqual([]);
  });

  it('rejects wrong credentials without creating a session', async () => {
    const store = configure();
    expect(await TestBed.inject(AppSessionService).signIn('armando@pungwe.demo', 'wrong')).toEqual({ ok: false, error: 'invalidCredentials' });
    expect(await store.get('session')).toBeNull();
  });

  it('bootstrap restores language, theme and session from device storage', async () => {
    const store = configure();
    await store.set('language', 'en');
    await store.set('theme', 'dark');
    await signInAs();
    TestBed.resetTestingModule();
    configure(store);
    await TestBed.inject(AppBootstrap).init();
    expect(TestBed.inject(TranslationService).language()).toBe('en');
    expect(TestBed.inject(ThemeService).resolved()).toBe('dark');
    expect(TestBed.inject(TripStore).activeTrip()).not.toBeNull();
    await TestBed.inject(SyncEngine).stop();
  });
});

describe('integration: trip workflow', () => {
  let workflow: TripWorkflowService;
  let trips: TripRepository;
  let connectivity: ConnectivityService;

  beforeEach(async () => {
    configure();
    connectivity = TestBed.inject(ConnectivityService);
    connectivity.deviceOnline.set(false);
    useTranslations('en');
    await signInAs();
    workflow = TestBed.inject(TripWorkflowService);
    trips = TestBed.inject(TripRepository);
  });

  it('completes the active trip end to end, then runs the next trip from acceptance to departure', async () => {
    // A second trip cannot start while the first is on the road.
    await workflow.perform('trp-002', 'accept');
    await passInspection('trp-002');
    await workflow.perform('trp-002', 'markReady');
    await expect(workflow.perform('trp-002', 'depart')).rejects.toEqual(new DomainRuleError(['otherTripActive']));

    await expect(workflow.perform('trp-001', 'arrive')).rejects.toBeInstanceOf(DomainRuleError);
    await workflow.updateStop('trp-001', 'stp-001-3', 'arrive');
    await workflow.updateStop('trp-001', 'stp-001-3', 'depart');
    await workflow.perform('trp-001', 'arrive', { locationNote: 'Portão do armazém' });

    const arrived = (await trips.getById('trp-001'))!;
    await TestBed.inject(DeliveryService).submit(arrived, {
      outcome: 'full',
      receiverName: 'J. Mussa',
      receiverRole: 'Fiel',
      notes: '',
      lines: TestBed.inject(DeliveryService).initialLines(arrived),
      failureReason: null,
      hasSignature: true,
      signature,
      photos: [],
      locationNote: '',
    });
    expect((await trips.getById('trp-001'))!.status).toBe('delivered');

    await expect(workflow.perform('trp-001', 'complete')).rejects.toEqual(new DomainRuleError(['endOdometerRequired']));
    const completed = await workflow.perform('trp-001', 'complete', { endOdometerKm: 412_975 });
    expect(completed).toMatchObject({ status: 'completed', endOdometerKm: 412_975 });

    const events = (await trips.listEvents('trp-001')).map((e) => e.type);
    expect(events).toEqual(expect.arrayContaining(['stopArrived', 'stopDeparted', 'arrived', 'delivered', 'completed']));
    expect(events.find((type) => type === 'arrived')).toBeDefined();
    const arrivalEvent = (await trips.listEvents('trp-001')).find((e) => e.type === 'arrived')!;
    expect(arrivalEvent.location).toEqual({ source: 'manual', description: 'Portão do armazém' });

    const departed = await workflow.perform('trp-002', 'depart');
    expect(departed.status).toBe('inTransit');
    expect(departed.stops[0].status).toBe('departed');
  });

  it('blocks departure after a safety-critical failure, creates an incident and allows a demo override', async () => {
    await workflow.perform('trp-002', 'accept');
    const trip = (await trips.getById('trp-002'))!;
    const inspections = TestBed.inject(InspectionService);
    const draft = await inspections.openDraft(trip);
    const result = await inspections.submit({
      ...draft,
      odometerKm: 412_400,
      items: draft.items.map((item) => (item.code === 'brakes' ? { ...item, result: 'fail', notes: 'Pedal esponjoso' } : { ...item, result: 'pass' })),
    });
    expect(result.safetyFailures.map((i) => i.code)).toEqual(['brakes']);
    expect(result.incidentId).not.toBeNull();
    expect((await trips.getById('trp-002'))!.status).toBe('inspectionRequired');
    await expect(workflow.perform('trp-002', 'markReady')).rejects.toEqual(new DomainRuleError(['safetyFailure']));

    await workflow.recordInspectionOverride('trp-002', result.inspection.id, 'Sup. Langa', 'Reparação verificada pela oficina móvel às 07:10');
    const ready = await workflow.perform('trp-002', 'markReady');
    expect(ready.status).toBe('readyToDepart');
    expect(ready.inspectionOverride?.authorization).toBe('demoUnverified');
  });

  it('records a failed delivery and keeps the trip at the destination awaiting dispatch', async () => {
    await workflow.updateStop('trp-001', 'stp-001-3', 'skip', { note: 'Paragem não necessária' });
    await workflow.perform('trp-001', 'arrive');
    const arrived = (await trips.getById('trp-001'))!;
    await TestBed.inject(DeliveryService).submit(arrived, {
      outcome: 'failed',
      receiverName: '',
      receiverRole: '',
      notes: 'Armazém encerrado para inventário',
      lines: TestBed.inject(DeliveryService).initialLines(arrived),
      failureReason: 'siteClosed',
      hasSignature: false,
      signature: null,
      photos: [],
      locationNote: '',
    });
    expect((await trips.getById('trp-001'))!.status).toBe('arrived');
    expect((await workflow.check((await trips.getById('trp-001'))!, 'confirmDelivery')).reasons).toEqual(['deliveryRequired']);
  });

  it('keeps offline events pending, then synchronises them when connectivity returns', async () => {
    const queue = TestBed.inject(SyncQueueService);
    await workflow.perform('trp-001', 'reportDelay', { reasonCode: 'roadCondition', note: 'Obras' });
    const op = queue.operations().find((o) => o.entityId === 'trp-001')!;
    expect(op.status).toBe('pending');
    expect(queue.stateFor('trip', 'trp-001')).toBe('pending');

    connectivity.deviceOnline.set(true);
    await TestBed.inject(SyncEngine).syncNow();
    expect(queue.operations().find((o) => o.id === op.id)!.status).toBe('synced');
  });

  it('marks a failed synchronisation, notifies the driver and succeeds on retry', async () => {
    const demo = TestBed.inject(DemoSettingsService);
    const queue = TestBed.inject(SyncQueueService);
    const engine = TestBed.inject(SyncEngine);
    await demo.update({ simulateServerErrors: true });
    connectivity.deviceOnline.set(true);
    await workflow.perform('trp-002', 'accept');
    await engine.syncNow();

    const op = queue.operations().find((o) => o.entityId === 'trp-002')!;
    expect(op).toMatchObject({ status: 'failed', retryCount: 1 });

    await demo.update({ simulateServerErrors: false });
    await engine.retry(op.id);
    expect(queue.operations().find((o) => o.id === op.id)!.status).toBe('synced');
  });

  it('submits an expense, syncs it and shows a demo review decision as a notification', async () => {
    const expenses = TestBed.inject(ExpenseService);
    const draft = await expenses.saveDraft(
      {
        category: 'tolls',
        amount: 250,
        currency: 'MZN',
        transactionDate: '2026-10-25T09:30:00.000Z',
        supplier: 'Portagem de Inchope',
        description: '',
        odometerKm: null,
        litres: null,
        pricePerLitre: null,
        hasReceipt: false,
        tripId: 'trp-001',
        vehicleId: 'veh-001',
        station: '',
        receipt: null,
      },
      null,
    );
    expect(draft.status).toBe('draft');
    const submitted = await expenses.submit(draft);
    connectivity.deviceOnline.set(true);
    await TestBed.inject(SyncEngine).syncNow();
    expect(TestBed.inject(SyncQueueService).stateFor('expense', submitted.id)).toBe('synced');

    await expect(expenses.simulateReview(submitted, 'approved')).rejects.toBeInstanceOf(DomainRuleError);
    const reviewing = await expenses.simulateReview(submitted, 'underReview');
    const approved = await expenses.simulateReview(reviewing, 'approved');
    expect(approved).toMatchObject({ status: 'approved', reviewIsDemo: true });
    expect(TestBed.inject(NotificationCenter).notifications()[0].type).toBe('expenseApproved');
  });

  it('resets demo data: local changes and the sync queue are discarded, the session stays', async () => {
    await workflow.perform('trp-002', 'accept');
    expect(TestBed.inject(SyncQueueService).operations().length).toBeGreaterThan(0);
    await TestBed.inject(AppSessionService).resetDemoData();
    expect((await trips.getById('trp-002'))!.status).toBe('assigned');
    expect(TestBed.inject(SyncQueueService).operations()).toEqual([]);
    expect(TestBed.inject(TripStore).trips().length).toBe(7);
  });
});
