/**
 * Client-side environment. Never place secrets here: everything in this file ships to the device.
 * Remote AI and Supabase service-role keys belong on the server (see docs/ai-integration.md).
 */
export const environment = {
  production: false,
  appVersion: '0.1.0',
  /** The app runs on local fixtures and a simulated sync adapter. */
  demoMode: true,
};
