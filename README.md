# FleetOps Driver

Driver-facing mobile app for the **FleetOps MZ** transport and fleet-management platform. It's built for professional truck drivers in Mozambique and the Southern African region.

Angular 21 (standalone, signals, zoneless) + Capacitor 8 for Android (iOS-ready). The data layer sits behind repository interfaces and has two implementations, chosen at build time:

| Build | Command | Data |
| --- | --- | --- |
| **Backend** (default, and the production build) | `npm start` | The FleetOps MZ Supabase project. A driver signs in with their **phone number and PIN** and sees the trips dispatch planned in the web application. **Read-only for now**: see below. |
| **Demo** | `npm run start:demo` | Local JSON fixtures, IndexedDB and a simulated sync adapter. No backend, API keys or credentials. Every feature is available. |

### Backend build: what works today

- **Sign-in.** A manager gives access on the driver's page of the web application ("Driver app access") and hands over the phone number and a 6-digit PIN. On the first sign-in the driver must choose their own PIN. Forgotten PIN: the manager resets it.
- **Profile and trips.** Read from `driver_profile()` and `driver_trips()`, copied into IndexedDB so they stay readable offline, and refreshed on sign-in, when the app returns to the foreground, when the connection returns, and once a minute.
- **Trip steps are recorded**: accept or report unable to accept, vehicle ready, departure, delay, resume, arrival, delivery and completion with the final odometer. They work without coverage and are sent in order through `driver_apply_operation()`. Dispatch has the last word: a step that no longer fits the trip is refused, explained to the driver, and the trip is shown as dispatch has it.
- **Expenses, fuel and receipts are recorded**, also without coverage. The office approves or rejects expenses in the web application; the driver sees the reason of a rejection, corrects the expense and submits it again. Fuel is not approved: it counts as soon as it arrives and only the office can change it. Drafts and unsent expenses, with their photos, survive a sign-out.
- **Proof of delivery is recorded**, also without coverage: full, partial or failed, with receiver, signature, photos and place. The record goes first and each file after it, so the office sees what has arrived even on a weak signal. After a failed attempt dispatch is notified and the driver can record another one. Trips from the office carry no quantities, so a partial delivery is explained in words. When dispatch marks a trip as delivered first, the driver can still add the proof.
- **Inspections are recorded**, also without coverage: every item of the checklist, odometer, notes and photos. A safety-critical failure raises an incident and holds the trip until a later inspection passes. The company can require a passed inspection before each departure (Settings, Operations, in the web application).
- **Incidents are recorded**, also without coverage, with photos and place. Dispatch is notified when the report arrives, and the driver reads its answer in the app. If the vehicle cannot continue, the trip is stopped until the driver resumes it.
- **Documents are shown**: the driver's own, those of their truck and trailer, and those of their trips, with the dates and a warning before they expire. A file stays on the phone once it was opened, so it opens again without coverage; it is removed when the office replaces it or the driver signs out.
- **Alerts come from the office**: a trip assigned, changed, cancelled or taken away, an expense approved or rejected, an answer to an incident, a missing proof of delivery, a document about to expire. They are read while the app is open. To get them with the app closed as well, see [Push messages](#push-messages).
- **Location is shared if the driver chooses to**, per trip and from departure to arrival: one position about every 5 minutes while the app is open, kept on the phone without coverage and sent later. The office sees the track on the trip page and the last position on its map; positions are deleted after 90 days. See [docs/gps-and-privacy.md](docs/gps-and-privacy.md).
- **Not recorded yet:** progress stop by stop. Its screens are closed by the `features` flags (`BACKEND_FEATURES` in [app-config.ts](src/app/core/config/app-config.ts)) until the backend has an endpoint for it (see [docs/supabase-migration.md](docs/supabase-migration.md)).

The backend settings are in [src/environments/backend.ts](src/environments/backend.ts). `driverLoginDomain` must match `DRIVER_LOGIN_DOMAIN` of the `driver-access` edge function. The backend itself (migration `driver_access` and the edge function) lives in the web project and must be deployed before anyone can sign in.

### Push messages

Off in this repository (`push: false` in `backend.ts`), because they need a Firebase project:

1. Put `google-services.json` of the Firebase project (Android app `mz.fleetops.driver`) in `android/app/`.
2. Set `push: true` in [src/environments/backend.ts](src/environments/backend.ts). Without the file, Android closes the app as soon as it registers.
3. Set up the server side: `docs/DEPLOYMENT.md` of the web project, "Push messages to drivers".

The driver turns them on under Alerts or Settings. A push message only announces what is in the list of alerts, so nothing is lost when one does not arrive.

> **Demo mode.** In the demo build, authentication, synchronisation and expense approval are simulated on the device and clearly labelled in the UI. None of this is production security.

## Prerequisites

| Tool | Version | Notes |
| --- | --- | --- |
| Node.js | 22 LTS or 24 | Tested with Node 24.22 |
| npm | 10+ | Tested with npm 11.19 |
| JDK | **21** | Only for Android builds (Capacitor 8). Android Studio's bundled JBR works. |
| Android SDK | Platform 36, build-tools 36 | Only for Android builds |

## Installation and local development

```bash
npm install
npm start            # http://localhost:4200, backend build
npm run start:demo   # http://localhost:4200, demo build
```

The first launch shows a short introduction, then the sign-in screen. In the demo build, data is seeded into IndexedDB on first run.

## Demo credentials

Demo build only. All accounts use the password **`demo1234`**. You can also tap an account on the sign-in screen to fill the form.

| Email | Driver | Organisation | What's interesting |
| --- | --- | --- | --- |
| `armando@pungwe.demo` | Armando Tembe | Transportes Pungwe, Lda. (Beira) | Trip in transit to Tete, an upcoming cross-border trip to Harare, history, rejected expense, possible duplicate toll |
| `celeste@pungwe.demo` | Celeste Machava | Transportes Pungwe, Lda. | Trip blocked by a safety-critical brake failure, licence expiring soon, expired roadworthiness |
| `faizal@lumbo.demo` | Faizal Ussene | Lumbo Logística, S.A. (Nacala) | A second tenant: a delayed trip, and no dispatch phone number configured |

Fixture dates are anchored to 2026-10-25. They are shifted by whole days when seeding, so the demo always looks current: today's trip departs today and documents expire relative to today.

## Features

Everything below is available in the demo build; for the backend build see "what works today" above.

- **Home: "My working day".** Current or next trip, progress, next stop, vehicle and trailer, alerts that need action, quick actions, emergency contact.
- **Trips.** Active, upcoming and completed filters plus search. Trip details cover cargo and containers, stops timeline, instructions, required documents, inspection, expenses, delivery, GPS and the trip log.
- **Trip workflow.** Every transition is validated by a domain state machine ([trip-state-machine.ts](src/app/core/domain/trip-state-machine.ts)):
  - accept, or report you can't accept (with a reason)
  - inspection, then mark the vehicle ready, then depart
  - arrive or skip intermediate stops, report delays, report incidents, resume
  - arrive at destination, confirm delivery, complete (requires the final odometer reading)
  - only one trip can be on the road at a time
- **Inspection checklist.** Pass / fail / N/A per item, notes, photos, odometer, and autosave on the device.
  - Safety-critical failures block departure and create an incident.
  - A clearly labelled **demo-only** supervisor override shows the workflow.
- **Expenses and fuel.** Categories, MZN / USD / ZAR (never converted), receipt photo, validation.
  - Status flow: draft → submitted → under review → approved / rejected. A demo-only review simulator lets you see the whole flow.
  - With the backend, the office decides and fuel goes from submitted to recorded.
  - Fuel log with a consumption figure that is explicitly an estimate, and only shown when there is enough data.
- **Proof of delivery.** Full, partial or failed delivery, per-line quantities (delivered / damaged / missing), receiver, signature pad (empty signatures are never accepted), photos and location evidence.
- **Incidents.** Type, severity, description, immediate action, photos and location.
  - The configured dispatch contact is shown; no numbers are invented.
  - When offline, the app warns explicitly that the report has not reached operations.
- **Offline-first sync.** Persistent IndexedDB queue with idempotent operation IDs, update coalescing, exponential backoff, rejected and conflict states, and a sync centre for review and manual retry.
- **GPS.** Real Capacitor Geolocation, foreground only.
  - Location evidence is attached to events only when permission is already granted.
  - Optional per-trip sharing, throttled to one position about every 5 minutes and paused in the background.
  - No fake fixes. See [docs/gps-and-privacy.md](docs/gps-and-privacy.md).
- **Assistive features.** Optional, offline and deterministic; nothing calls an external AI service.
  - Trip briefing built from trip data.
  - Rule-based expense anomaly hints.
  - Incident-report structuring that never adds facts.
  - See [docs/ai-integration.md](docs/ai-integration.md).
- **Notifications, documents, profile, settings.**
  - In-app alerts with read state.
  - Document expiry status, based on recorded dates only.
  - Optional local device reminders.
- **Languages and themes.** Portuguese (Mozambique, default) and English, switchable at runtime. Light, dark and system themes. All times shown in Africa/Maputo.

## Commands

| Command | Purpose |
| --- | --- |
| `npm start` | Dev server, backend build |
| `npm run start:demo` | Dev server, demo build |
| `npm test` | Unit, component and integration tests (Vitest, single run) |
| `npm run test:watch` | Tests in watch mode |
| `npm run lint` | ESLint (TypeScript and template accessibility rules) |
| `npm run build:prod` | Production build to `dist/fleetops-driver/browser` |
| `npm run cap:sync` | Production build, then copy to the Android project |
| `npm run cap:open` | Open the Android project in Android Studio |
| `npm run android:run` | Build and run on a connected device or emulator |

## Capacitor Android

```bash
npm run cap:sync
npm run cap:open        # then Run ▶ in Android Studio
```

The command-line debug build needs JDK 21 and the SDK path in `android/local.properties`. See [docs/android-development.md](docs/android-development.md) for details, permissions and what needs real-device validation. No signed release APK is produced by this repository.

## Resetting demo data

Go to **Profile → Settings → Demo tools → Reset demo data**. A confirmation lists what will be discarded: every local change, including changes that were never sent, plus photos and signatures. Language and theme are kept, and nothing outside the app's own storage is touched. Clearing site data in the browser also resets everything.

## Known limitations

- Where a trip is along its route is not known to the backend, so stops in between stay pending until the trip arrives.
- In the demo build, authentication, sync and expense approval are **simulated locally**. The demo has no push messages and no document files.
- After signing out without a connection, the phone can still show a push message of that driver until it has coverage or someone signs in.
- Location sharing works only while the app is open on the screen. With the phone locked, or another app in front (a navigation app, for example), no position is recorded until the driver comes back. Background tracking is intentionally not implemented; [docs/gps-and-privacy.md](docs/gps-and-privacy.md) says what it would take.
- Routes are shown as planned stops. There is no map, turn-by-turn navigation, live ETA or traffic data.
- Fixture attachments (receipts and signatures "on server") are metadata only, with no image bytes.
- The fuel consumption figure is a rough estimate that assumes full-tank fills.
- Native camera, GPS, notifications, filesystem, keyboard and safe-area behaviour need validation on a real Android device (see the Android guide).

## Documentation

- [Architecture](docs/architecture.md)
- [Domain model](docs/domain-model.md)
- [Offline sync](docs/offline-sync.md)
- [GPS and privacy](docs/gps-and-privacy.md)
- [AI integration](docs/ai-integration.md)
- [Supabase migration](docs/supabase-migration.md)
- [Android development](docs/android-development.md)
