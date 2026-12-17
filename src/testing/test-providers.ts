import { EnvironmentProviders, makeEnvironmentProviders, Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Routes } from '@angular/router';
import en from '../assets/i18n/en.json';
import ptMZ from '../assets/i18n/pt-MZ.json';
import { ALL_FEATURES, APP_CONFIG, AppConfig, DEFAULT_APP_CONFIG } from '../app/core/config/app-config';
import { LocationService } from '../app/core/gps/location-service';
import { Dictionary } from '../app/core/i18n/translation-key';
import { TranslationService } from '../app/core/i18n/translation.service';
import { AppSessionService } from '../app/core/services/app-session.service';
import { Clock } from '../app/core/services/clock';
import { DemoSettingsService } from '../app/core/services/demo-settings.service';
import { PushPlatform } from '../app/core/services/push-platform';
import { AttachmentStore } from '../app/core/storage/attachment-store';
import { KeyValueStore, MemoryKeyValueStore } from '../app/core/storage/key-value-store';
import { FixtureSeeder } from '../app/data-access/mock/fixture-seeder';
import { provideMockDataAccess } from '../app/data-access/providers';
import { FakeLocationService, FakePushPlatform, FixedClock, MemoryAttachmentStore } from './fakes';

export const TEST_CONFIG: AppConfig = {
  ...DEFAULT_APP_CONFIG,
  // The suites run the demo data layer, whatever backend the build is configured for.
  demoMode: true,
  backend: null,
  features: ALL_FEATURES,
  allowDemoInspectionOverride: true,
  sync: { ...DEFAULT_APP_CONFIG.sync, baseBackoffMs: 1_000, maxAutomaticRetries: 3, sweepIntervalMs: 3_600_000 },
};

/** Full mock data layer with deterministic platform fakes. */
export function provideTestEnvironment(config: Partial<AppConfig> = {}, routes: Routes = []): (Provider | EnvironmentProviders)[] {
  return [
    provideRouter(routes),
    provideMockDataAccess(),
    makeEnvironmentProviders([
      { provide: KeyValueStore, useClass: MemoryKeyValueStore },
      { provide: AttachmentStore, useClass: MemoryAttachmentStore },
      { provide: LocationService, useClass: FakeLocationService },
      { provide: PushPlatform, useClass: FakePushPlatform },
      { provide: Clock, useClass: FixedClock },
      { provide: APP_CONFIG, useValue: { ...TEST_CONFIG, ...config } },
    ]),
  ];
}

/** Registers both dictionaries synchronously and selects a language. */
export function useTranslations(language: 'pt-MZ' | 'en' = 'en'): TranslationService {
  const i18n = TestBed.inject(TranslationService);
  i18n.register('en', en as Dictionary);
  i18n.register('pt-MZ', ptMZ as Dictionary);
  i18n.language.set(language);
  return i18n;
}

/** Seeds fixtures, disables simulated latency and signs in as the given demo driver. */
export async function signInAs(email = 'armando@pungwe.demo'): Promise<void> {
  await TestBed.inject(FixtureSeeder).ensureSeeded();
  await TestBed.inject(DemoSettingsService).update({ latencyMs: 0 });
  const result = await TestBed.inject(AppSessionService).signIn(email, 'demo1234');
  if (!result.ok) {
    throw new Error(`Test sign-in failed for ${email}`);
  }
}

export function fixedClock(): FixedClock {
  return TestBed.inject(Clock) as FixedClock;
}

export function fakeLocation(): FakeLocationService {
  return TestBed.inject(LocationService) as FakeLocationService;
}
