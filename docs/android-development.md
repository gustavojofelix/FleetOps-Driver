# Android development

## Toolchain

| Tool | Version | Notes |
| --- | --- | --- |
| Capacitor | 8.5 | Android platform in `android/` |
| JDK | **21** | Android Studio's bundled JBR (`<Android Studio>/jbr`) works. JDK 11 or 17 will fail. |
| Android SDK | compileSdk / targetSdk 36, minSdk 24 | See `android/variables.gradle` |
| App ID | `mz.fleetops.driver` | **Placeholder.** Change it in `capacitor.config.ts` and `android/app/build.gradle` before the first store release; it can't be changed afterwards. |

## Build and run

```bash
npm run cap:sync            # ng build --configuration production && npx cap sync android
npm run cap:open            # open in Android Studio, then Run ▶ on a device/emulator
npm run android:run         # or run directly on a connected device
```

To build from the command line on Windows (PowerShell):

```powershell
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
"sdk.dir=$($env:LOCALAPPDATA -replace '\\','/')/Android/Sdk" | Set-Content android\local.properties
cd android; .\gradlew.bat assembleDebug
# → android/app/build/outputs/apk/debug/app-debug.apk
```

A **debug** APK was built successfully with this setup. No signed release build exists. A release build needs:

- a keystore, kept outside the repository
- `signingConfigs` in Gradle
- versioning (`versionCode` / `versionName`)
- an R8/ProGuard review

## Permissions

`android/app/src/main/AndroidManifest.xml` declares only what implemented features need:

| Permission | Why |
| --- | --- |
| `INTERNET` | Future backend; Capacitor default |
| `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION` | Foreground location for trip events and optional in-trip sharing |
| `ACCESS_NETWORK_STATE` | Merged from `@capacitor/network` |
| `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK` | Merged from `@capacitor/local-notifications` and `@capacitor/push-notifications` for optional document reminders and push messages |

Deliberately **not** requested:

| Permission | Reason |
| --- | --- |
| `ACCESS_BACKGROUND_LOCATION` | No background tracking |
| `CAMERA` | The system camera intent needs no permission |
| Storage | Photos are not saved to the gallery |
| `SCHEDULE_EXACT_ALARM` | Removed with `tools:node="remove"` |

`android:allowBackup="false"` prevents local evidence and queue data from being copied into cloud backups.

## Native shell behaviour

- `viewport-fit=cover` plus CSS `env(safe-area-inset-*)` tokens pad the header, bottom navigation and pages around cutouts.
- The keyboard uses native resize mode (`Keyboard.setResizeMode`). Form action bars are sticky above the bottom navigation.
- The status bar uses light content over the dark header in both themes.
- The splash screen (`launchAutoHide: false`) is hidden after bootstrap completes.
- The launcher icon and splash use the default Capacitor assets. Generate branded ones with `npx @capacitor/assets generate --android` from a 1024×1024 source in `assets/`.

## Real-device validation still required

Browser tests and a successful build do **not** prove native behaviour. Check the following on at least one low-end and one mid-range Android device (Android 10 and 14 or later):

- [ ] Location permission flow, including the approximate vs. precise choice; denied and "don't ask again" states; GPS disabled; fix accuracy and timeouts outdoors; location sharing over a real trip, with the phone locked and unlocked
- [ ] In-trip sharing pauses in the background and resumes in the foreground; battery use over 2+ hours
- [ ] Camera capture via `takePhoto`, then the file stored under app data and the thumbnail shown with `convertFileSrc`
- [ ] Signature pad: touch latency and stylus input; the image is legible in dark theme
- [ ] Offline (airplane mode): actions are saved; sync resumes on reconnect and on app resume
- [ ] IndexedDB persistence across app kill and restart, and under storage pressure
- [ ] Local-notification permission (Android 13+) and reminder delivery
- [ ] Push messages (with Firebase): turning them on, arrival with the app closed, opening the trip by tapping one, none after signing out
- [ ] Documents: PDF and photo open in the phone's viewer, also in airplane mode after the first time
- [ ] Safe areas on devices with a notch or punch-hole; gesture vs. 3-button navigation
- [ ] Keyboard does not cover inputs or primary actions on small screens (360 dp)
- [ ] Hardware back button: navigates back within the app and exits only from the first screen (handler in `AppBootstrap`)
