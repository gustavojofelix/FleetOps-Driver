import { BackendEnvironment } from './environment.model';

/** Production project of FleetOps MZ (also used by `npm start`, like the web application). */
export const PRODUCTION_BACKEND: BackendEnvironment = {
  supabaseUrl: 'https://wvyibznxvicorywiapgu.supabase.co',
  supabaseAnonKey:
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Ind2eWliem54dmljb3J5d2lhcGd1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQzNzk4MTMsImV4cCI6MjEwOTk1NTgxM30.Zb1QGEnLTlCXSDeihoPZqnszl1v-XEnsIfvpFwdLKrE',
  driverLoginDomain: 'drivers.fleetops.app',
  // Turn on together with android/app/google-services.json (README, "Push messages").
  push: false,
};
