import { Environment } from './environment.model';

/** Demo build (`npm run start:demo`): local fixtures, simulated sign-in and sync, no server. */
export const environment: Environment = {
  production: false,
  appVersion: '0.1.0-demo',
  backend: null,
};
