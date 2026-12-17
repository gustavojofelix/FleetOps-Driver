import { PRODUCTION_BACKEND } from './backend';
import { Environment } from './environment.model';

/**
 * Client-side environment. Never place secrets here: everything in this file ships to the device.
 * Remote AI and Supabase service-role keys belong on the server (see docs/ai-integration.md).
 */
export const environment: Environment = {
  production: false,
  appVersion: '0.1.0',
  backend: PRODUCTION_BACKEND,
};
