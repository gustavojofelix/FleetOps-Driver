import { inject, Injectable, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Geolocation, Position } from '@capacitor/geolocation';
import { APP_CONFIG } from '../config/app-config';
import { GpsPosition } from '../models/gps-position';
import {
  LocationErrorCode,
  LocationPermission,
  LocationResult,
  LocationService,
  LocationServiceStatus,
  PositionRequestOptions,
} from './location-service';

/**
 * Location through Capacitor Geolocation (native) or the browser Geolocation API (web).
 * Foreground only: no background permission is requested and watching stops when asked.
 */
@Injectable()
export class CapacitorLocationService extends LocationService {
  private readonly config = inject(APP_CONFIG).gps;
  private watchId: string | null = null;

  readonly status = signal<LocationServiceStatus>({ state: 'idle' });
  readonly permission = signal<LocationPermission>('prompt');
  readonly latest = signal<GpsPosition | null>(null);
  readonly watching = signal(false);

  async checkPermission(): Promise<LocationPermission> {
    if (!this.supported()) {
      return this.setPermission('unsupported');
    }
    try {
      const status = await Geolocation.checkPermissions();
      return this.setPermission(mapPermission(status.location));
    } catch {
      // Browsers without the Permissions API: the state is only known after a request.
      return this.setPermission('prompt');
    }
  }

  async requestPermission(): Promise<LocationPermission> {
    if (!this.supported()) {
      return this.setPermission('unsupported');
    }
    if (Capacitor.isNativePlatform()) {
      try {
        const status = await Geolocation.requestPermissions({ permissions: ['location'] });
        return this.setPermission(mapPermission(status.location));
      } catch {
        return this.setPermission('denied');
      }
    }
    // The web has no explicit request API; a position request triggers the browser prompt.
    const result = await this.getCurrentPosition();
    if (result.ok) {
      return this.setPermission('granted');
    }
    return this.setPermission(result.error === 'permissionDenied' ? 'denied' : this.permission());
  }

  async getCurrentPosition(options: Partial<PositionRequestOptions> = {}): Promise<LocationResult> {
    if (!this.supported()) {
      this.status.set({ state: 'error', error: 'unsupported' });
      return { ok: false, error: 'unsupported' };
    }
    this.status.set({ state: 'locating' });
    try {
      const raw = await Geolocation.getCurrentPosition({
        enableHighAccuracy: options.highAccuracy ?? true,
        timeout: options.timeoutMs ?? this.config.positionTimeoutMs,
        maximumAge: options.maximumAgeMs ?? this.config.maximumAgeMs,
      });
      const position = toGpsPosition(raw);
      this.acceptFix(position);
      return { ok: true, position };
    } catch (error) {
      const code = mapLocationError(error);
      if (code === 'permissionDenied') {
        this.permission.set('denied');
      }
      this.status.set({ state: 'error', error: code });
      return { ok: false, error: code };
    }
  }

  async startWatching(onFix: (position: GpsPosition) => void): Promise<boolean> {
    if (this.watchId || !this.supported()) {
      return this.watchId !== null;
    }
    try {
      this.watchId = await Geolocation.watchPosition(
        {
          // Balanced accuracy and a long interval keep battery use low on long trips.
          enableHighAccuracy: false,
          timeout: this.config.positionTimeoutMs,
          maximumAge: this.config.maximumAgeMs,
          minimumUpdateInterval: 60_000,
          interval: 120_000,
        },
        (raw, error) => {
          if (raw) {
            const position = toGpsPosition(raw);
            this.acceptFix(position);
            onFix(position);
          } else if (error) {
            this.status.set({ state: 'error', error: mapLocationError(error) });
          }
        },
      );
      this.watching.set(true);
      return true;
    } catch (error) {
      this.status.set({ state: 'error', error: mapLocationError(error) });
      return false;
    }
  }

  async stopWatching(): Promise<void> {
    if (this.watchId) {
      const id = this.watchId;
      this.watchId = null;
      await Geolocation.clearWatch({ id }).catch(() => undefined);
    }
    this.watching.set(false);
  }

  private acceptFix(position: GpsPosition): void {
    this.latest.set(position);
    this.permission.set('granted');
    this.status.set({ state: 'fix', position });
  }

  private setPermission(permission: LocationPermission): LocationPermission {
    this.permission.set(permission);
    return permission;
  }

  private supported(): boolean {
    return Capacitor.isNativePlatform() || (typeof navigator !== 'undefined' && 'geolocation' in navigator);
  }
}

function mapPermission(state: string): LocationPermission {
  if (state === 'granted') {
    return 'granted';
  }
  if (state === 'denied') {
    return 'denied';
  }
  return 'prompt';
}

function toGpsPosition(raw: Position): GpsPosition {
  return {
    latitude: raw.coords.latitude,
    longitude: raw.coords.longitude,
    accuracyMeters: raw.coords.accuracy,
    altitudeMeters: raw.coords.altitude ?? null,
    speedMps: raw.coords.speed ?? null,
    headingDegrees: raw.coords.heading ?? null,
    fixedAt: new Date(raw.timestamp).toISOString(),
    source: 'device',
  };
}

/** Normalises browser GeolocationPositionError codes and Capacitor native error messages. */
export function mapLocationError(error: unknown): LocationErrorCode {
  if (typeof error === 'object' && error !== null) {
    const code = (error as { code?: unknown }).code;
    if (code === 1) {
      return 'permissionDenied';
    }
    if (code === 2) {
      return 'unavailable';
    }
    if (code === 3) {
      return 'timeout';
    }
  }
  const message = (error instanceof Error ? error.message : String(error)).toLowerCase();
  if (message.includes('denied') || message.includes('permission')) {
    return 'permissionDenied';
  }
  if (message.includes('timeout') || message.includes('timed out')) {
    return 'timeout';
  }
  if (message.includes('unavailable') || message.includes('disabled') || message.includes('services')) {
    return 'unavailable';
  }
  if (message.includes('not implemented') || message.includes('not supported')) {
    return 'unsupported';
  }
  return 'unknown';
}
