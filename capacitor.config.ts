import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Capacitor configuration for FleetOps Driver.
 *
 * `appId` is a placeholder reverse-domain identifier. Replace it with the
 * organisation's final identifier before publishing to Google Play — it cannot
 * be changed after the first store release.
 */
const config: CapacitorConfig = {
  appId: 'mz.fleetops.driver',
  appName: 'FleetOps Driver',
  webDir: 'dist/fleetops-driver/browser',
  android: {
    // Mixed content and cleartext traffic stay disabled; the app talks only to HTTPS backends.
    allowMixedContent: false,
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: false,
      backgroundColor: '#0f1d2e',
      showSpinner: false,
    },
    Keyboard: {
      resizeOnFullScreen: true,
    },
    LocalNotifications: {
      iconColor: '#0f8b7d',
    },
  },
};

export default config;
