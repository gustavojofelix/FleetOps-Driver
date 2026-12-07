import { Signal } from '@angular/core';
import { GpsPosition } from '../models/gps-position';

export type LocationPermission = 'granted' | 'denied' | 'prompt' | 'unsupported';

export type LocationErrorCode = 'permissionDenied' | 'unavailable' | 'timeout' | 'unsupported' | 'unknown';

export type LocationResult = { ok: true; position: GpsPosition } | { ok: false; error: LocationErrorCode };

/** Observable state of the location provider, shown in the GPS status card. */
export type LocationServiceStatus =
  | { state: 'idle' }
  | { state: 'locating' }
  | { state: 'fix'; position: GpsPosition }
  | { state: 'error'; error: LocationErrorCode };

export interface PositionRequestOptions {
  highAccuracy: boolean;
  timeoutMs: number;
  maximumAgeMs: number;
}

/**
 * Device location abstraction. Implementations must report real fixes only and never
 * substitute fake coordinates when a fix is unavailable.
 */
export abstract class LocationService {
  abstract readonly status: Signal<LocationServiceStatus>;
  abstract readonly permission: Signal<LocationPermission>;
  /** The most recent valid fix in this app session, if any. */
  abstract readonly latest: Signal<GpsPosition | null>;
  abstract readonly watching: Signal<boolean>;

  abstract checkPermission(): Promise<LocationPermission>;
  /** Asks the OS for foreground ("while using the app") permission. Never background. */
  abstract requestPermission(): Promise<LocationPermission>;
  abstract getCurrentPosition(options?: Partial<PositionRequestOptions>): Promise<LocationResult>;
  /** Starts a foreground watch; `onFix` receives each real position. */
  abstract startWatching(onFix: (position: GpsPosition) => void): Promise<boolean>;
  abstract stopWatching(): Promise<void>;
}
