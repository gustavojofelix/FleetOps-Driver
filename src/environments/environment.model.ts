/** The FleetOps MZ backend (the same Supabase project the web application uses). */
export interface BackendEnvironment {
  supabaseUrl: string;
  /**
   * The anon (publishable) key is meant to ship in the app: data is protected by the database,
   * not by hiding this key. NEVER put the service_role key here.
   */
  supabaseAnonKey: string;
  /** Must match `DRIVER_LOGIN_DOMAIN` of the `driver-access` edge function. */
  driverLoginDomain: string;
  /**
   * Whether this build receives push messages. Only with `google-services.json` of the Firebase
   * project in `android/app/`: without that file Android closes the app when it registers.
   */
  push: boolean;
}

/** Settings chosen at build time: see `fileReplacements` in angular.json. */
export interface Environment {
  production: boolean;
  appVersion: string;
  /** `null` runs the app in demo mode: local fixtures, simulated sign-in and sync. */
  backend: BackendEnvironment | null;
}
