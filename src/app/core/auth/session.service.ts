import { inject, Injectable } from '@angular/core';
import { AuthFailure, AuthRepository } from '../../data-access/repositories/auth.repository';
import { newId } from '../../shared/utils/id';
import { APP_CONFIG } from '../config/app-config';
import { DriverSession } from '../models/session';
import { Clock } from '../services/clock';
import { KeyValueStore } from '../storage/key-value-store';
import { SessionStore } from './session-store';

const SESSION_KEY = 'session';

export type SignInResult = { ok: true } | { ok: false; error: AuthFailure };

/** Sign-in, sign-out and session restoration. Credentials are never persisted. */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly auth = inject(AuthRepository);
  private readonly store = inject(KeyValueStore);
  private readonly sessions = inject(SessionStore);
  private readonly clock = inject(Clock);
  private readonly config = inject(APP_CONFIG);

  async signIn(email: string, password: string): Promise<SignInResult> {
    let outcome;
    try {
      outcome = await this.auth.signIn(email, password);
    } catch {
      return { ok: false, error: 'unavailable' };
    }
    if (!outcome.ok) {
      return outcome;
    }
    const issuedAt = this.clock.now();
    const session: DriverSession = {
      sessionId: newId('ses'),
      driverId: outcome.driverId,
      organizationId: outcome.organizationId,
      issuedAt: issuedAt.toISOString(),
      expiresAt: new Date(issuedAt.getTime() + this.config.sessionDurationHours * 3_600_000).toISOString(),
      provider: 'mock',
    };
    await this.store.set(SESSION_KEY, session);
    this.sessions.session.set(session);
    return { ok: true };
  }

  /** Restores a persisted, unexpired session. Returns whether one was restored. */
  async restore(): Promise<boolean> {
    const saved = await this.store.get<DriverSession>(SESSION_KEY);
    if (!saved || typeof saved.driverId !== 'string' || typeof saved.organizationId !== 'string') {
      return false;
    }
    if (Date.parse(saved.expiresAt) <= this.clock.now().getTime()) {
      await this.store.remove(SESSION_KEY);
      return false;
    }
    this.sessions.session.set(saved);
    return true;
  }

  async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.store.remove(SESSION_KEY);
    this.sessions.session.set(null);
  }
}
