# Architecture

## Layers

Screens call application and domain services. Those services call repository abstractions, which resolve to mock or remote implementations.

```
features/*  (pages, feature components — UI only)
   │  signals in, method calls out
core/domain/*  (TripWorkflowService, InspectionService, ExpenseService, DeliveryService,
                IncidentService, DocumentService + pure rule modules)
   │
data-access/repositories/*  (abstract classes = DI tokens)
   │
data-access/mock/*  (IndexedDB + JSON fixtures)   ⇄   future data-access/supabase/*
```

Platform capabilities sit beside the domain, each behind its own abstraction:

| Capability | Abstraction | Implementation |
| --- | --- | --- |
| Small preferences | `KeyValueStore` | Capacitor Preferences (`MemoryKeyValueStore` in tests) |
| Operational data | `LocalDatabase` | IndexedDB via `idb` |
| Photos and signatures | `AttachmentStore` | Filesystem (native) / IndexedDB blobs (web) |
| Location | `LocationService` | Capacitor Geolocation (`FakeLocationService` in tests) |
| Sync | `SyncTransport` | `MockSyncTransport` (local simulator) |
| Assistant | `AiProvider` | `MockAiProvider` (deterministic, offline) |
| Connectivity | `ConnectivityService` | Capacitor Network + demo "force offline" switch |

Everything is wired in [`data-access/providers.ts`](../src/app/data-access/providers.ts) through `provideMockDataAccess()` and `providePlatformServices()`. To switch backends, swap the provider function. Screens and domain services stay the same.

## Folder layout

```
src/app/
  core/
    ai/          provider abstraction, mock provider, anomaly rules, facade
    auth/        SessionStore (current session), SessionService
    config/      AppConfig token (time zone, thresholds, prerequisites), inspection template
    domain/      state machine, rules, workflow and feature services
    gps/         LocationService, Capacitor implementation, TripLocationService
    guards/      auth, guest and unsaved-changes guards
    i18n/        TranslationService, typed keys, LocaleFormatService
    layout/      ShellLayout, AppHeader, BottomNavigation
    models/      one interface or union per file
    services/    bootstrap, session orchestration, stores, theme, toasts, dialogs, reminders
    storage/     KeyValueStore, LocalDatabase, AttachmentStore, record guards
    sync/        SyncQueueService, SyncEngine, SyncTransport
  data-access/   repository abstractions, mock implementations, adapters, providers
  features/      one folder per feature; each page has .ts/.html/.scss
  shared/        reusable components, pipes, icons, utilities
src/assets/
  data/          JSON fixtures (seed data)
  i18n/          pt-MZ.json, en.json
src/styles/      tokens, themes, typography, utilities
src/testing/     test fakes and providers
```

## State management

Signals are used throughout. Stores are thin services that hold signals and are refreshed from repositories: `TripStore`, `ExpenseService.expenses`, `NotificationCenter`, `SyncQueueService.operations`, and `DriverContextService`.

Components derive view state with `computed()`. Writes go through services, which persist first and then update the signal. RxJS appears only where Angular APIs produce observables, such as router events and `valueChanges`; those are converted with `toSignal`.

## Start-up

`provideAppInitializer` runs `AppBootstrap.init()` before the first route renders:

1. Load preferences: language, theme, demo settings, onboarding flag, reminders, assistive features.
2. Seed fixtures if needed.
3. Initialise connectivity monitoring.
4. Restore the session and load session data.
5. Start the sync engine.
6. Hide the native splash screen.

A static boot splash in `index.html` covers the time before Angular renders.

## Routing and navigation

- Every page is lazy-loaded with `loadComponent`.
- Route `data` gives the header title key and back behaviour.
- The bottom navigation has five destinations: Home, My trips, Expenses, Alerts, Profile.
- Inspection, delivery, delay, briefing and incidents are contextual pages reached from the trip.
- Forms with unsaved input use `unsavedChangesGuard`.

## Design system

- Colours, spacing, radii, touch targets and safe areas are CSS custom properties ([`_tokens.scss`](../src/styles/_tokens.scss), [`_themes.scss`](../src/styles/_themes.scss)).
- Components never hard-code colours. The fixed exceptions are the always-dark header and the white signature pad, which must stay legible as evidence.
- `ThemeService` sets `data-theme` on `<html>`.
- Shared utility classes cover layout, cards, buttons, forms, banners and badges, so component styles stay small.

## Internationalisation

- `TranslationService` loads bundled JSON dictionaries as lazy chunks, so they work offline.
- The `translate` pipe is typed against `TranslationKey`, which is derived from `en.json`. A missing or misspelt key in a template is a **compile error**.
- Keys that come from data (notifications, insights) use `translateDynamic`.
- A test enforces identical key sets and placeholders across languages.
- Dates, numbers and currency go through `LocaleFormatService` and always use the configured time zone (`Africa/Maputo`).

## Security posture of the demo

Mock repositories filter by organisation and driver through `ScopedCollection`. This mirrors, but does **not** replace, server-side Row Level Security. See [supabase-migration.md](supabase-migration.md).

There are no secrets in the client. Demo passwords exist only as SHA-256 hashes in a fixture, and the session object never contains a password.
