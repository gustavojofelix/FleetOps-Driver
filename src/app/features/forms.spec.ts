import { TestBed } from '@angular/core/testing';
import { WritableSignal } from '@angular/core';
import { ExpenseRepository } from '../data-access/repositories/expense.repository';
import { IncidentRepository } from '../data-access/repositories/incident.repository';
import { TripRepository } from '../data-access/repositories/trip.repository';
import { AttachmentRef } from '../core/models/attachment-ref';
import { ConnectivityService } from '../core/services/connectivity.service';
import { SyncQueueService } from '../core/sync/sync-queue.service';
import { LocalDatabase } from '../core/storage/local-database';
import { DialogService } from '../core/services/dialog.service';
import { buttonByText, setInputValue, settle, text } from '../../testing/dom';
import { provideTestEnvironment, signInAs, useTranslations } from '../../testing/test-providers';
import { DeliveryPage } from './delivery/delivery-page/delivery-page';
import { ExpenseFormPage } from './expenses/expense-form-page/expense-form-page';
import { IncidentFormPage } from './incidents/incident-form-page/incident-form-page';
import { InspectionPage } from './inspections/inspection-page/inspection-page';

const autoConfirm = () => {
  const dialogs = TestBed.inject(DialogService);
  dialogs.open = async () => ({ confirmed: true, choice: null, note: '' });
  dialogs.confirm = async () => true;
};

describe('driver forms', () => {
  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideTestEnvironment() });
    TestBed.inject(ConnectivityService).deviceOnline.set(false);
    useTranslations('en');
    await signInAs();
    autoConfirm();
  });

  it('inspection: requires answers, then submits a passing inspection', async () => {
    const fixture = TestBed.createComponent(InspectionPage);
    fixture.componentRef.setInput('tripId', 'trp-002');
    await settle(fixture);
    const root = fixture.nativeElement as HTMLElement;

    buttonByText(fixture, 'Submit inspection').click();
    await settle(fixture);
    expect(text(fixture)).toContain('Choose OK, Fail or N/A.');

    for (const option of [...root.querySelectorAll<HTMLButtonElement>('button[role="radio"]')].filter((b) => b.textContent?.trim() === 'OK')) {
      option.click();
    }
    setInputValue(root.querySelector('#odometer') as HTMLInputElement, '412900', 'change');
    await settle(fixture);
    buttonByText(fixture, 'Submit inspection').click();
    await vi.waitFor(async () => {
      await settle(fixture);
      expect(text(fixture)).toContain('No safety-critical failures');
    });
    expect(TestBed.inject(SyncQueueService).operations().some((op) => op.entityType === 'inspection')).toBe(true);
  });

  it('expense: validates and submits, queueing the record for sync', async () => {
    const fixture = TestBed.createComponent(ExpenseFormPage);
    await settle(fixture);
    const root = fixture.nativeElement as HTMLElement;

    buttonByText(fixture, 'Submit for review').click();
    await settle(fixture);
    expect(text(fixture)).toContain('This field is required.');

    const category = root.querySelector('#exp-category') as HTMLSelectElement;
    category.value = [...category.options].find((o) => o.textContent?.trim() === 'Tolls')!.value;
    category.dispatchEvent(new Event('change'));
    setInputValue(root.querySelector('#exp-amount') as HTMLInputElement, '250');
    setInputValue(root.querySelector('#exp-supplier') as HTMLInputElement, 'Portagem de Inchope');
    await settle(fixture);
    buttonByText(fixture, 'Submit for review').click();
    const saved = await vi.waitFor(async () => {
      await settle(fixture);
      const expense = (await TestBed.inject(ExpenseRepository).listMine()).find((e) => e.supplier === 'Portagem de Inchope');
      expect(TestBed.inject(SyncQueueService).stateFor('expense', expense!.id)).toBe('pending');
      return expense;
    });
    expect(saved).toMatchObject({ status: 'submitted', category: 'tolls', amount: { amountMinor: 25_000, currency: 'MZN' }, tripId: 'trp-001' });
    expect(TestBed.inject(SyncQueueService).stateFor('expense', saved!.id)).toBe('pending');
  });

  it('delivery: refuses to confirm without a signature, then records a partial delivery', async () => {
    const trips = TestBed.inject(TripRepository);
    const db = TestBed.inject(LocalDatabase);
    const trip = (await trips.getById('trp-001'))!;
    await db.put('trips', { ...trip, status: 'arrived' });

    const fixture = TestBed.createComponent(DeliveryPage);
    fixture.componentRef.setInput('tripId', 'trp-001');
    await settle(fixture);
    const root = fixture.nativeElement as HTMLElement;

    setInputValue(root.querySelector('#delivered-1') as HTMLInputElement, '0');
    setInputValue(root.querySelector('#damaged-1') as HTMLInputElement, '1');
    await settle(fixture);
    setInputValue(root.querySelector('#remarks-1') as HTMLInputElement, 'Contentor com selo partido — recusado');
    setInputValue(root.querySelector('#receiver-name') as HTMLInputElement, 'R. Nhantumbo');
    await settle(fixture);
    buttonByText(fixture, 'Confirm delivery').click();
    await settle(fixture);
    expect(text(fixture)).toContain('The receiver must sign.');

    const signature: AttachmentRef = { id: 'sig-1', kind: 'signature', mimeType: 'image/png', sizeBytes: 1200, createdAt: '', storage: 'indexeddb', path: null };
    (fixture.componentInstance as unknown as { signature: WritableSignal<AttachmentRef | null> }).signature.set(signature);
    await settle(fixture);
    buttonByText(fixture, 'Confirm delivery').click();
    await vi.waitFor(async () => {
      await settle(fixture);
      expect((await trips.getById('trp-001'))!.status).toBe('delivered');
    });
    const [delivery] = await db.getAll('deliveries').then((all) => all.filter((d) => d.tripId === 'trp-001'));
    expect(delivery).toMatchObject({ outcome: 'partial', receiverName: 'R. Nhantumbo', signature: { id: 'sig-1' } });
  });

  it('incident: shows the offline warning, structures the text on request and saves locally', async () => {
    const fixture = TestBed.createComponent(IncidentFormPage);
    await settle(fixture);
    const root = fixture.nativeElement as HTMLElement;
    expect(text(fixture)).toContain('has NOT reached the operations team');

    setInputValue(root.querySelector('#inc-description') as HTMLTextAreaElement, 'camião avariado, motor sobreaquecido na EN7');
    await settle(fixture);
    buttonByText(fixture, 'Prepare draft').click();
    await settle(fixture);
    expect(text(fixture)).toContain('Suggested type: Breakdown');
    buttonByText(fixture, 'Use this text').click();
    await settle(fixture);
    expect((root.querySelector('#inc-description') as HTMLTextAreaElement).value).toBe('Camião avariado, motor sobreaquecido na EN7.');

    buttonByText(fixture, 'Save incident report').click();
    await vi.waitFor(async () => {
      await settle(fixture);
      expect((await TestBed.inject(TripRepository).getById('trp-001'))!.status).toBe('incidentReported');
    });
    const saved = (await TestBed.inject(IncidentRepository).listMine()).find((i) => i.description.startsWith('Camião avariado'));
    expect(saved).toMatchObject({ type: 'breakdown', tripId: 'trp-001', assistantUsed: true });
  });
});
