# GPS and privacy

## What is implemented

`LocationService` ([`location-service.ts`](../src/app/core/gps/location-service.ts)) exposes typed operations: check and request permission, get the current position, start or stop a foreground watch, the latest valid fix, and a status signal.

`CapacitorLocationService` implements it:

- **Android and iOS:** Capacitor Geolocation with an explicit `requestPermissions({ permissions: ['location'] })`.
- **Browser:** the browser Geolocation API. There is no request API on the web, so a position request triggers the browser prompt. If geolocation is missing, the service reports `unsupported`.

Errors are normalised to `permissionDenied`, `unavailable`, `timeout`, `unsupported` or `unknown`, and each has a translated message and a manual fallback.

## Rules the app follows

- **No fake fixes.** If there is no permission or no valid position, the event is stored with `{ source: 'manual', description }` or `{ source: 'none' }`. Coordinates are only ever displayed from a real fix, labelled *Device GPS*, or *Browser location (development)* on the web.
- **Event evidence without surprises.** `TripLocationService.captureForEvent` uses GPS only when permission is **already granted**, so the app never prompts in the middle of a workflow. Forms show the current state and offer an "Allow location" button and a manual description field.
- **Tracking only by choice.**
  - Sharing is started explicitly per trip ("Share location during this trip") and only while the trip is on the road.
  - Only one trip at a time.
  - A pill in the header shows it's active.
  - It stops on trip completion, sign-out, demo reset or manual stop.
- **Foreground only.**
  - The watch is cleared when the app goes to the background (`appStateChange`) and restarted on resume; the UI shows "paused".
  - `ACCESS_BACKGROUND_LOCATION` is not declared.
- **Battery.** The watch uses `enableHighAccuracy: false` with a 1–2 minute update interval, and stores at most one position every 5 minutes (`gps.trackingRecordIntervalMs`).
- **Offline.** Position records are stored locally and queued as `position` operations.

The Location and privacy page (Profile → Location and privacy) explains this to drivers, in both languages.

## Not implemented (by design)

**Background tracking.** It would need a dedicated provider, for example a foreground-service plugin with a persistent notification, plus:

- `ACCESS_BACKGROUND_LOCATION` and `FOREGROUND_SERVICE_LOCATION` permissions, and a Play Store declaration
- lifecycle handling for Doze and app standby
- a privacy-policy update and device testing on several OEM builds

If you add it, put it behind a separate `BackgroundLocationProvider` and keep `TripLocationService` as the only caller.

**Maps, routing and ETA.** Routes are shown as the dispatcher's planned stops. Live ETAs, traffic and road conditions are not invented. A map, if added later, must use a provider key that is restricted by app signature or delivered by the backend.

## Needs real-device validation

- Permission prompts on Android 12+, including the approximate vs. precise choice.
- Behaviour with GPS disabled at OS level, in airplane mode and in tunnels.
- Watch pause and resume on background and foreground.
- Battery impact over a multi-hour trip.
