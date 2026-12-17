import { inject, Injectable } from '@angular/core';
import { AuthFailure, AuthRepository, PinChangeOutcome } from '../../data-access/repositories/auth.repository';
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

  /** `identifier` is the e-mail of a demo account, or the driver's phone number; `secret` the password or PIN. */
  async signIn(identifier: string, secret: string): Promise<SignInResult> {
    let outcome;
    try {
      outcome = await this.auth.signIn(identifier, secret);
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
      provider: this.auth.provider,
      mustChangePin: outcome.mustChangePin,
    };
    await this.store.set(SESSION_KEY, session);
    this.sessions.session.set(session);
    return { ok: true };
  }

  /** Restores a persisted session that is still good. Returns whether one was restored. */
  async restore(): Promise<boolean> {
    const saved = await this.store.get<DriverSession>(SESSION_KEY);
    if (!saved || typeof saved.driverId !== 'string' || typeof saved.organizationId !== 'string') {
      return false;
    }
    if (!(await this.stillValid(saved))) {
      await this.store.remove(SESSION_KEY);
      return false;
    }
    this.sessions.session.set(saved);
    return true;
  }

  /** The driver's own PIN replaces the one the company handed over. */
  async changePin(pin: string): Promise<PinChangeOutcome> {
    let outcome: PinChangeOutcome;
    try {
      outcome = await this.auth.changePin(pin);
    } catch {
      return { ok: false, error: 'unavailable' };
    }
    const session = this.sessions.session();
    if (outcome.ok && session) {
      const next: DriverSession = { ...session, mustChangePin: false };
      await this.store.set(SESSION_KEY, next);
      this.sessions.session.set(next);
    }
    return outcome;
  }

  async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.store.remove(SESSION_KEY);
    this.sessions.session.set(null);
  }

  private async stillValid(saved: DriverSession): Promise<boolean> {
    // A session of the demo build means nothing to the backend, and the other way round.
    if ((saved.provider ?? 'mock') !== this.auth.provider) {
      return false;
    }
    if (saved.provider === 'supabase') {
      // How long a login lasts is the backend's decision, not this device's.
      return this.auth.hasLogin();
    }
    return Date.parse(saved.expiresAt) > this.clock.now().getTime();
  }
}
