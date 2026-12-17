export type AuthFailure = 'invalidCredentials' | 'noDriverAccess' | 'unavailable';

export type AuthOutcome =
  | { ok: true; driverId: string; organizationId: string; mustChangePin: boolean }
  | { ok: false; error: AuthFailure };

export type PinChangeFailure = 'samePin' | 'rejected' | 'unavailable';
export type PinChangeOutcome = { ok: true } | { ok: false; error: PinChangeFailure };

/**
 * Verifies driver credentials. The mock implementation checks documented demo accounts locally
 * (e-mail and password); the Supabase implementation signs in with phone number and PIN.
 */
export abstract class AuthRepository {
  /** Recorded in the session, so a session of one mode is never restored in the other. */
  abstract readonly provider: 'mock' | 'supabase';
  abstract signIn(identifier: string, secret: string): Promise<AuthOutcome>;
  abstract signOut(): Promise<void>;
  /** Whether the login behind a saved session still exists on this device. */
  abstract hasLogin(): Promise<boolean>;
  abstract changePin(pin: string): Promise<PinChangeOutcome>;
}
