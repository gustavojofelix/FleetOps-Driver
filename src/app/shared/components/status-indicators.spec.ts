import { TestBed } from '@angular/core/testing';
import { ConnectivityService } from '../../core/services/connectivity.service';
import { DemoSettingsService } from '../../core/services/demo-settings.service';
import { SyncQueueService } from '../../core/sync/sync-queue.service';
import { settle, text } from '../../../testing/dom';
import { provideTestEnvironment, signInAs, useTranslations } from '../../../testing/test-providers';
import { OfflineIndicator } from './offline-indicator/offline-indicator';
import { SyncStateBadge } from './sync-state-badge/sync-state-badge';
import { SyncStatusIndicator } from './sync-status-indicator/sync-status-indicator';

describe('connectivity and sync indicators', () => {
  let connectivity: ConnectivityService;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideTestEnvironment() });
    connectivity = TestBed.inject(ConnectivityService);
    connectivity.deviceOnline.set(false);
    useTranslations('en');
    await signInAs();
  });

  it('offline banner appears only while offline and mentions pending work', async () => {
    const fixture = TestBed.createComponent(OfflineIndicator);
    await TestBed.inject(SyncQueueService).enqueue({ entityType: 'expense', entityId: 'x', operationType: 'create', payload: {}, baseVersion: null });
    await settle(fixture);
    expect(text(fixture)).toContain('You are offline');
    expect(text(fixture)).toContain('1 change(s)');

    connectivity.deviceOnline.set(true);
    await settle(fixture);
    expect(text(fixture)).not.toContain('You are offline');
  });

  it('labels the demo "force offline" setting distinctly', async () => {
    connectivity.deviceOnline.set(true);
    await TestBed.inject(DemoSettingsService).update({ forceOffline: true });
    const fixture = TestBed.createComponent(OfflineIndicator);
    await settle(fixture);
    expect(text(fixture)).toContain('Offline mode (demo setting)');
  });

  it('header chip reflects offline, pending and attention states', async () => {
    const queue = TestBed.inject(SyncQueueService);
    const fixture = TestBed.createComponent(SyncStatusIndicator);
    await settle(fixture);
    expect(text(fixture)).toContain('Offline');

    const op = await queue.enqueue({ entityType: 'expense', entityId: 'x', operationType: 'create', payload: {}, baseVersion: null });
    await settle(fixture);
    expect(text(fixture)).toContain('1');

    await queue.persist({ ...op, status: 'rejected', error: { code: 'V', message: 'bad', retryable: false } });
    await settle(fixture);
    expect(text(fixture)).toContain('Check');
  });

  it('record badge distinguishes saved on device, pending, synchronised and failed', async () => {
    const queue = TestBed.inject(SyncQueueService);
    const fixture = TestBed.createComponent(SyncStateBadge);
    fixture.componentRef.setInput('entityType', 'expense');
    fixture.componentRef.setInput('entityId', 'x');
    fixture.componentRef.setInput('localOnly', true);
    await settle(fixture);
    expect(text(fixture)).toContain('Saved on device');

    fixture.componentRef.setInput('localOnly', false);
    await settle(fixture);
    expect(text(fixture)).toContain('Synchronised');

    const op = await queue.enqueue({ entityType: 'expense', entityId: 'x', operationType: 'create', payload: {}, baseVersion: null });
    await settle(fixture);
    expect(text(fixture)).toContain('Saved on device');
    expect(text(fixture)).toContain('waiting for network');

    // Online with a slow server: the operation is in flight, not yet synchronised.
    await TestBed.inject(DemoSettingsService).update({ latencyMs: 60_000 });
    connectivity.deviceOnline.set(true);
    await settle(fixture);
    expect(text(fixture)).toContain('Pending sync');

    await queue.persist({ ...op, status: 'failed', error: { code: 'X', message: 'x', retryable: false } });
    await settle(fixture);
    expect(text(fixture)).toContain('Sync failed');
  });
});
