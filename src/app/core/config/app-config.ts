import { InjectionToken } from '@angular/core';
import { environment } from '../../../environments/environment';
import { BackendEnvironment } from '../../../environments/environment.model';

export interface SyncConfig {
  /** Maximum automatic attempts before an operation needs a manual retry. */
  maxAutomaticRetries: number;
  baseBackoffMs: number;
  maxBackoffMs: number;
  /** Background sweep interval while the app is in the foreground. */
  sweepIntervalMs: number;
}

export interface GpsConfig {
  /** Timeout for a single position request. */
  positionTimeoutMs: number;
  /** Accept a cached fix younger than this for event evidence. */
  maximumAgeMs: number;
  /** Minimum interval between stored positions while foreground tracking is on. */
  trackingRecordIntervalMs: number;
}

export interface AnomalyThresholds {
  /** Flag fuel litres above this share of the tank capacity. */
  fuelTankShare: number;
  /** Flag a fuel price per litre this far above the median of comparable records (0.25 = +25%). */
  fuelPriceDeviation: number;
  /** Flag category spend above budget by this share (0.15 = +15%). */
  budgetOverrunShare: number;
  /** Two expenses within this window with equal amount and category look duplicated. */
  duplicateWindowHours: number;
  /** Receipts are expected above this amount (in minor units, per currency). */
  receiptRequiredAboveMinor: Record<string, number>;
}

export interface TripPrerequisites {
  requireEndOdometer: boolean;
  requireDeliverySignature: boolean;
}

/**
 * What a driver can record. A feature is off while the backend does not receive it: its screens
 * are hidden, so nothing looks sent that dispatch never gets. Trip steps (accept, depart, arrive,
 * deliver...) and the sync centre are always there.
 */
export interface FeatureFlags {
  /** Arrival and departure at each stop between origin and destination. */
  stopProgress: boolean;
  inspections: boolean;
  expenses: boolean;
  /** Receiver, signature, photos and quantities. Without it a delivery is simply confirmed. */
  proofOfDelivery: boolean;
  incidents: boolean;
  documents: boolean;
  notifications: boolean;
  /** Sharing the position while driving. Steps carry a location whenever the driver allows it. */
  locationSharing: boolean;
}
export type Feature = keyof FeatureFlags;

export const ALL_FEATURES: FeatureFlags = {
  stopProgress: true,
  inspections: true,
  expenses: true,
  proofOfDelivery: true,
  incidents: true,
  documents: true,
  notifications: true,
  locationSharing: true,
};

/** What the FleetOps MZ backend receives today beyond trip steps. Turn on as it gains endpoints. */
export const BACKEND_FEATURES: FeatureFlags = {
  stopProgress: false,
  inspections: false,
  expenses: false,
  proofOfDelivery: false,
  incidents: false,
  documents: false,
  notifications: false,
  locationSharing: false,
};

export interface AppConfig {
  appVersion: string;
  /** Local fixtures, simulated sign-in and sync. False when the app talks to the backend. */
  demoMode: boolean;
  /** The FleetOps MZ backend, or `null` in demo mode. */
  backend: BackendEnvironment | null;
  features: FeatureFlags;
  defaultLanguage: 'pt-MZ' | 'en';
  /** Initial default; designed to become an organisation-level setting. */
  timeZone: string;
  documentExpiryWarningDays: number;
  sessionDurationHours: number;
  sync: SyncConfig;
  gps: GpsConfig;
  anomalies: AnomalyThresholds;
  trip: TripPrerequisites;
  /** Allow the demo-only inspection override workflow. Must be false for production builds. */
  allowDemoInspectionOverride: boolean;
}

export const DEFAULT_APP_CONFIG: AppConfig = {
  appVersion: environment.appVersion,
  demoMode: environment.backend === null,
  backend: environment.backend,
  features: environment.backend === null ? ALL_FEATURES : BACKEND_FEATURES,
  defaultLanguage: 'pt-MZ',
  timeZone: 'Africa/Maputo',
  documentExpiryWarningDays: 30,
  sessionDurationHours: 24 * 14,
  sync: {
    // A truck can be out of coverage for days: with the backend the app never gives up by itself.
    maxAutomaticRetries: environment.backend === null ? 6 : Number.MAX_SAFE_INTEGER,
    baseBackoffMs: 5_000,
    maxBackoffMs: 5 * 60_000,
    sweepIntervalMs: 60_000,
  },
  gps: {
    positionTimeoutMs: 15_000,
    maximumAgeMs: 60_000,
    trackingRecordIntervalMs: 5 * 60_000,
  },
  anomalies: {
    fuelTankShare: 1.0,
    fuelPriceDeviation: 0.25,
    budgetOverrunShare: 0.15,
    duplicateWindowHours: 12,
    receiptRequiredAboveMinor: { MZN: 50_000, USD: 1_000, ZAR: 15_000 },
  },
  trip: {
    requireEndOdometer: true,
    requireDeliverySignature: true,
  },
  allowDemoInspectionOverride: environment.backend === null,
};

export const APP_CONFIG = new InjectionToken<AppConfig>('APP_CONFIG', {
  providedIn: 'root',
  factory: () => DEFAULT_APP_CONFIG,
});
