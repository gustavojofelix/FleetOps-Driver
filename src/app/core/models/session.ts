import { IsoDateTime } from './common';

/** Local mock session. Holds no password and is not a production security token. */
export interface DriverSession {
  sessionId: string;
  driverId: string;
  organizationId: string;
  issuedAt: IsoDateTime;
  expiresAt: IsoDateTime;
  provider: 'mock';
}
