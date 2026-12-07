import { computed, Injectable, signal } from '@angular/core';
import { DriverSession } from '../models/session';
import { AccessDeniedError } from '../../shared/utils/errors';

/**
 * Holds the current session. Mock repositories read it to scope data to the signed-in
 * driver and organisation — the same boundary Supabase RLS will enforce server-side.
 */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  readonly session = signal<DriverSession | null>(null);
  readonly isAuthenticated = computed(() => this.session() !== null);

  require(): DriverSession {
    const session = this.session();
    if (!session) {
      throw new AccessDeniedError('No active session');
    }
    return session;
  }
}
