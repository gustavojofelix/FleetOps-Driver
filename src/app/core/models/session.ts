import { IsoDateTime } from './common';

/**
 * Who is signed in on this device. Holds no password and no token: with the backend, the login
 * itself is kept by the Supabase client; in demo mode this record is all there is.
 */
export interface DriverSession {
  sessionId: string;
  driverId: string;
  organizationId: string;
  issuedAt: IsoDateTime;
  expiresAt: IsoDateTime;
  provider: 'mock' | 'supabase';
  /** The driver signed in with a PIN handed over by the company and must choose their own. */
  mustChangePin?: boolean;
}
