export type AuthFailure = 'invalidCredentials' | 'unavailable';

export type AuthOutcome =
  | { ok: true; driverId: string; organizationId: string }
  | { ok: false; error: AuthFailure };

/**
 * Verifies driver credentials. The mock implementation checks documented demo accounts locally;
 * a Supabase implementation will call `auth.signInWithPassword` and read the driver profile.
 */
export abstract class AuthRepository {
  abstract signIn(email: string, password: string): Promise<AuthOutcome>;
  abstract signOut(): Promise<void>;
}
