import { Injectable, signal } from '@angular/core';
import { LocationErrorCode, LocationPermission, LocationResult, LocationService, LocationServiceStatus } from '../app/core/gps/location-service';
import { AttachmentKind, AttachmentRef } from '../app/core/models/attachment-ref';
import { GpsPosition } from '../app/core/models/gps-position';
import { Clock } from '../app/core/services/clock';
import { PushEvents, PushPermission, PushPlatform } from '../app/core/services/push-platform';
import { AttachmentStore } from '../app/core/storage/attachment-store';

/** Matches the fixture anchor date, so seeded data is not shifted in tests. */
export const TEST_NOW = new Date('2026-10-25T12:00:00+02:00');

@Injectable()
export class FixedClock extends Clock {
  current = new Date(TEST_NOW);

  override now(): Date {
    return new Date(this.current);
  }

  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

/** Scriptable location provider. Never invents a fix unless the test supplies one. */
@Injectable()
export class FakeLocationService extends LocationService {
  readonly status = signal<LocationServiceStatus>({ state: 'idle' });
  readonly permission = signal<LocationPermission>('prompt');
  readonly latest = signal<GpsPosition | null>(null);
  readonly watching = signal(false);

  nextPermission: LocationPermission = 'granted';
  nextResult: LocationResult = { ok: false, error: 'unavailable' };
  private watcher: ((position: GpsPosition) => void) | null = null;

  async checkPermission(): Promise<LocationPermission> {
    return this.permission();
  }

  async requestPermission(): Promise<LocationPermission> {
    this.permission.set(this.nextPermission);
    return this.nextPermission;
  }

  async getCurrentPosition(): Promise<LocationResult> {
    if (this.nextResult.ok) {
      this.latest.set(this.nextResult.position);
      this.status.set({ state: 'fix', position: this.nextResult.position });
    } else {
      this.status.set({ state: 'error', error: this.nextResult.error });
    }
    return this.nextResult;
  }

  async startWatching(onFix: (position: GpsPosition) => void): Promise<boolean> {
    this.watcher = onFix;
    this.watching.set(true);
    return true;
  }

  async stopWatching(): Promise<void> {
    this.watcher = null;
    this.watching.set(false);
  }

  emit(position: GpsPosition): void {
    this.watcher?.(position);
  }

  fail(error: LocationErrorCode): void {
    this.nextResult = { ok: false, error };
  }
}

export function gpsFix(overrides: Partial<GpsPosition> = {}): GpsPosition {
  return {
    latitude: -19.8436,
    longitude: 34.8389,
    accuracyMeters: 12,
    altitudeMeters: null,
    speedMps: null,
    headingDegrees: null,
    fixedAt: TEST_NOW.toISOString(),
    source: 'device',
    ...overrides,
  };
}

/** Keeps attachment bytes in memory (jsdom has no Capacitor filesystem). */
@Injectable()
export class MemoryAttachmentStore extends AttachmentStore {
  readonly files = new Map<string, Blob>();
  private counter = 0;

  async save(blob: Blob, kind: AttachmentKind): Promise<AttachmentRef> {
    const id = `att-test-${++this.counter}`;
    this.files.set(id, blob);
    return { id, kind, mimeType: blob.type, sizeBytes: blob.size, createdAt: TEST_NOW.toISOString(), storage: 'indexeddb', path: null };
  }

  async resolveUrl(ref: AttachmentRef): Promise<string | null> {
    return this.files.has(ref.id) ? `blob:test/${ref.id}` : null;
  }

  async read(ref: AttachmentRef): Promise<Blob | null> {
    return this.files.get(ref.id) ?? null;
  }

  async remove(ref: AttachmentRef): Promise<void> {
    this.files.delete(ref.id);
  }

  async keepOnly(refs: readonly AttachmentRef[]): Promise<void> {
    const kept = new Set(refs.map((ref) => ref.id));
    [...this.files.keys()].filter((id) => !kept.has(id)).forEach((id) => this.files.delete(id));
  }
}

/** A phone whose push service the test plays. Unavailable, like a browser, unless the test says so. */
@Injectable()
export class FakePushPlatform extends PushPlatform {
  available = false;
  current: PushPermission = 'prompt';
  /** What the driver answers when asked. */
  answer: PushPermission = 'granted';
  token = 'token-1';
  events: PushEvents | null = null;
  readonly calls: string[] = [];

  async permission(): Promise<PushPermission> {
    return this.current;
  }

  async requestPermission(): Promise<PushPermission> {
    this.calls.push('ask');
    this.current = this.answer;
    return this.current;
  }

  async listen(events: PushEvents): Promise<void> {
    this.calls.push('listen');
    this.events = events;
  }

  async createChannel(name: string): Promise<void> {
    this.calls.push(`channel:${name}`);
  }

  async register(): Promise<void> {
    this.calls.push('register');
    this.events?.token(this.token);
  }

  async unregister(): Promise<void> {
    this.calls.push('unregister');
  }
}
