import { PRODUCTION_BACKEND } from './backend';
import { Environment } from './environment.model';

/** Production environment. Never place secrets here: everything in this file ships to the device. */
export const environment: Environment = {
  production: true,
  appVersion: '0.1.0',
  backend: PRODUCTION_BACKEND,
};
