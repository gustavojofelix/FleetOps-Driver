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
  - Sharing is started explicitly per trip ("Share location during this trip") and only between departure and arrival.
  - Only one trip at a time.
  - A pill in the header shows it's active.
  - It stops by itself on arrival, when dispatch ends the trip or gives it to someone else, on sign-out and on demo reset, and whenever the driver stops it.
  - It goes on when the system closed the app and the driver opens it again, if the permission is still there. The app does not ask for it again by itself.
- **Foreground only.**
  - The watch is cleared when the app goes to the background (`appStateChange`) and restarted on resume; the UI shows "paused".
  - `ACCESS_BACKGROUND_LOCATION` is not declared.
- **Battery.** The watch uses `enableHighAccuracy: false` with a 1–2 minute update interval, and records at most one position every 5 minutes (`gps.trackingRecordIntervalMs`). Starting to share and returning to the app ask for a position at once, because drivers often open it only for a moment.
- **Offline.** Positions wait in the queue as `position` operations, after the steps of their trip. The sync centre only counts them. With the backend nothing else is stored on the phone, and each one is deleted as soon as the server has answered. Unsent ones stay after a sign-out and go out when the same driver signs in again.
- **The server decides too.** `driver_submit_position()` keeps a position only if the app noted it between the departure and the arrival of a trip that is still the driver's. It answers `accepted` with the code `notKept` for the others, so they disappear without bothering the driver.
- **Who sees it, and for how long.** The members of the driver's company: the track on the trip page and the last position on the dashboard map. Shared positions are deleted after 90 days. A position recorded as evidence of an event is part of that event and stays with it.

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
- Watch pause and resume on background and foreground, and sharing after the system closed the app.
- Battery impact over a multi-hour trip.
