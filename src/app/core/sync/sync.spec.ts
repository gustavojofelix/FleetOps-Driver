import { TestBed } from '@angular/core/testing';
import { SyncOperation } from '../models/sync-operation';
import { ConnectivityService } from '../services/connectivity.service';
import { DemoSettingsService } from '../services/demo-settings.service';
import { LocalDatabase } from '../storage/local-database';
import { fixedClock, provideTestEnvironment, signInAs } from '../../../testing/test-providers';
import { SyncEngine } from './sync-engine.service';
import { SyncQueueService } from './sync-queue.service';
import { SyncSendResult, SyncTransport } from './sync-transport';

/** Transport whose answers are scripted per call. */
class ScriptedTransport extends SyncTransport {
  readonly kind = 'remote' as const;
  readonly sent: SyncOperation[] = [];
  answers: SyncSendResult[] = [];

  async send(operation: SyncOperation): Promise<SyncSendResult> {
    this.sent.push(operation);
    return this.answers.shift() ?? { kind: 'accepted', serverVersion: null };
  }
}

describe('sync queue', () => {
  let queue: SyncQueueService;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideTestEnvironment() });
    TestBed.inject(ConnectivityService).deviceOnline.set(false);
    await signInAs();
    queue = TestBed.inject(SyncQueueService);
  });

  it('persists operations across a fresh load (app restart)', async () => {
    await queue.enqueue({ entityType: 'expense', entityId: 'e1', operationType: 'create', payload: { a: 1 }, baseVersion: null });
    queue.reset();
    await queue.load();
    expect(queue.operations()).toHaveLength(1);
    expect(queue.operations()[0]).toMatchObject({ entityId: 'e1', status: 'pending', retryCount: 0 });
  });

  it('ignores a duplicate submission with the same operation ID', async () => {
    const first = await queue.enqueue({ entityType: 'tripEvent', entityId: 'ev1', operationType: 'create', payload: {}, baseVersion: null, operationId: 'op-ev1' });
    const second = await queue.enqueue({ entityType: 'tripEvent', entityId: 'ev1', operationType: 'create', payload: {}, baseVersion: null, operationId: 'op-ev1' });
    expect(second.id).toBe(first.id);
    expect(queue.operations()).toHaveLength(1);
  });

  it('coalesces unsent updates into the latest snapshot but never merges transitions', async () => {
    await queue.enqueue({ entityType: 'expense', entityId: 'e1', operationType: 'create', payload: { v: 1 }, baseVersion: null });
    await queue.enqueue({ entityType: 'expense', entityId: 'e1', operationType: 'update', payload: { v: 2 }, baseVersion: 1 });
    expect(queue.operations()).toHaveLength(1);
    expect(queue.operations()[0]).toMatchObject({ operationType: 'create', payload: { v: 2 } });

    await queue.enqueue({ entityType: 'trip', entityId: 't1', operationType: 'transition', payload: { a: 'depart' }, baseVersion: 1 });
    await queue.enqueue({ entityType: 'trip', entityId: 't1', operationType: 'transition', payload: { a: 'arrive' }, baseVersion: 2 });
    expect(queue.operations().filter((op) => op.entityId === 't1')).toHaveLength(2);
  });

  it('reports per-record state', async () => {
    expect(queue.stateFor('expense', 'none')).toBeNull();
    await queue.enqueue({ entityType: 'expense', entityId: 'e1', operationType: 'create', payload: {}, baseVersion: null });
    expect(queue.stateFor('expense', 'e1')).toBe('pending');
    expect(queue.pendingCount()).toBe(1);
  });
});

describe('sync engine', () => {
  let queue: SyncQueueService;
  let engine: SyncEngine;
  let transport: ScriptedTransport;
  let connectivity: ConnectivityService;

  beforeEach(async () => {
    transport = new ScriptedTransport();
    TestBed.configureTestingModule({ providers: [...provideTestEnvironment(), { provide: SyncTransport, useValue: transport }] });
    connectivity = TestBed.inject(ConnectivityService);
    connectivity.deviceOnline.set(false);
    await signInAs();
    queue = TestBed.inject(SyncQueueService);
    engine = TestBed.inject(SyncEngine);
  });

  const enqueue = (entityId = 'e1') => queue.enqueue({ entityType: 'expense', entityId, operationType: 'create', payload: { amount: { amountMinor: 100, currency: 'MZN' } }, baseVersion: null });

  it('keeps operations pending while offline and sends them when connectivity returns', async () => {
    await enqueue();
    await engine.syncNow();
    expect(transport.sent).toHaveLength(0);
    expect(queue.operations()[0].status).toBe('pending');

    connectivity.deviceOnline.set(true);
    await engine.syncNow();
    expect(transport.sent).toHaveLength(1);
    expect(queue.operations()[0]).toMatchObject({ status: 'synced' });
    expect(queue.stateFor('expense', 'e1')).toBe('synced');
  });

  it('retries retryable failures with backoff and stops after the automatic limit', async () => {
    connectivity.deviceOnline.set(true);
    transport.answers = [
      { kind: 'retryable', code: 'SERVER_UNAVAILABLE', message: 'down' },
      { kind: 'retryable', code: 'SERVER_UNAVAILABLE', message: 'down' },
      { kind: 'retryable', code: 'SERVER_UNAVAILABLE', message: 'down' },
    ];
    await enqueue();
    await engine.syncNow();
    let op = queue.operations()[0];
    expect(op).toMatchObject({ status: 'failed', retryCount: 1 });
    expect(op.error?.retryable).toBe(true);
    expect(op.nextAttemptAt).not.toBeNull();

    // Before the backoff elapses nothing is sent.
    await engine.syncNow();
    expect(transport.sent).toHaveLength(1);

    fixedClock().advance(10 * 60_000);
    await engine.syncNow();
    fixedClock().advance(10 * 60_000);
    await engine.syncNow();
    op = queue.operations()[0];
    expect(op).toMatchObject({ status: 'failed', retryCount: 3 });
    expect(op.error?.retryable).toBe(false);
    expect(queue.attentionCount()).toBe(1);

    // Manual retry resets and succeeds.
    await engine.retry(op.id);
    expect(queue.operations()[0].status).toBe('synced');
  });

  it('marks permanent validation errors as rejected without retrying', async () => {
    connectivity.deviceOnline.set(true);
    transport.answers = [{ kind: 'rejected', code: 'VALIDATION_FAILED', message: 'bad' }];
    await enqueue();
    await engine.syncNow();
    expect(queue.operations()[0]).toMatchObject({ status: 'rejected' });
    expect(queue.stateFor('expense', 'e1')).toBe('failed');
  });

  it('treats a duplicate acknowledgement as synchronised', async () => {
    connectivity.deviceOnline.set(true);
    transport.answers = [{ kind: 'duplicate' }];
    await enqueue();
    await engine.syncNow();
    expect(queue.operations()[0].status).toBe('synced');
  });

  it('keeps local work on conflict and lets the driver resend explicitly', async () => {
    connectivity.deviceOnline.set(true);
    transport.answers = [{ kind: 'conflict', serverVersion: 5, message: 'newer' }];
    await queue.enqueue({ entityType: 'expense', entityId: 'e1', operationType: 'update', payload: { v: 'local' }, baseVersion: 3 });
    await engine.syncNow();
    const op = queue.operations()[0];
    expect(op.status).toBe('conflict');
    expect(op.payload).toEqual({ v: 'local' });

    await engine.keepLocalVersion(op.id);
    expect(transport.sent.at(-1)?.baseVersion).toBeNull();
    expect(queue.operations()[0].status).toBe('synced');
  });

  it('holds later operations for a record until earlier ones succeed', async () => {
    connectivity.deviceOnline.set(true);
    transport.answers = [{ kind: 'retryable', code: 'X', message: 'x' }];
    await queue.enqueue({ entityType: 'trip', entityId: 't1', operationType: 'transition', payload: 1, baseVersion: 1 });
    await queue.enqueue({ entityType: 'trip', entityId: 't1', operationType: 'transition', payload: 2, baseVersion: 2 });
    await engine.syncNow();
    expect(transport.sent).toHaveLength(1);
    expect(queue.operations()[1].status).toBe('pending');
  });

  it('uses the mock adapter idempotently when the same operation is replayed', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: provideTestEnvironment() });
    await signInAs();
    const realQueue = TestBed.inject(SyncQueueService);
    const db = TestBed.inject(LocalDatabase);
    await TestBed.inject(DemoSettingsService).update({ latencyMs: 0 });
    const op = await realQueue.enqueue({ entityType: 'tripEvent', entityId: 'ev', operationType: 'create', payload: {}, baseVersion: null, operationId: 'op-replay' });
    const mock = TestBed.inject(SyncTransport);
    expect((await mock.send(op)).kind).toBe('accepted');
    expect((await mock.send(op)).kind).toBe('duplicate');
    expect(await db.get('mockServer', 'op-replay')).not.toBeNull();
  });
});
