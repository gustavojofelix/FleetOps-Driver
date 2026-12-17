import { inject, Injectable } from '@angular/core';
import { Preferences } from '@capacitor/preferences';
import type { SupabaseClient } from '@supabase/supabase-js';
import { APP_CONFIG } from '../../core/config/app-config';
import {
  BackendError,
  BackendFailure,
  DriverBackend,
  RemoteProfile,
  RemoteTrip,
} from './driver-backend';

/** Where the Supabase client keeps the login: app-private preferences, like the session pointer. */
const loginStorage = {
  getItem: async (key: string): Promise<string | null> => (await Preferences.get({ key })).value,
  setItem: (key: string, value: string): Promise<void> => Preferences.set({ key, value }),
  removeItem: (key: string): Promise<void> => Preferences.remove({ key }),
};

interface RpcError {
  code?: string;
}

/** `DriverBackend` over supabase-js. The library is loaded on first use, never in demo builds. */
@Injectable()
export class SupabaseDriverBackend extends DriverBackend {
  private readonly config = inject(APP_CONFIG);
  private clientPromise: Promise<SupabaseClient> | null = null;

  async signIn(email: string, pin: string): Promise<{ mustChangePin: boolean }> {
    const client = await this.client();
    const { data, error } = await client.auth.signInWithPassword({ email, password: pin });
    if (error || !data.user) {
      throw new BackendError(
        error?.code === 'invalid_credentials' || error?.status === 400
          ? 'invalidCredentials'
          : 'unavailable',
      );
    }
    return { mustChangePin: data.user.user_metadata?.['must_change_pin'] === true };
  }

  async signOut(): Promise<void> {
    // Local scope: the login is forgotten on this device even without a connection.
    await (await this.client()).auth.signOut({ scope: 'local' }).catch(() => undefined);
  }

  async hasLogin(): Promise<boolean> {
    const client = await this.client();
    const { data, error } = await client.auth.getSession();
    if (data.session) {
      return true;
    }
    // The token could not be renewed for lack of a connection: the login is still there.
    return error !== null && isRetryable(error);
  }

  async changePin(pin: string): Promise<void> {
    const client = await this.client();
    const { error } = await client.auth.updateUser({
      password: pin,
      data: { must_change_pin: false },
    });
    if (!error) {
      return;
    }
    if (error.code === 'same_password') {
      throw new BackendError('samePin');
    }
    throw new BackendError(isRetryable(error) ? 'unavailable' : 'rejected');
  }

  profile(): Promise<RemoteProfile> {
    return this.rpc<RemoteProfile>('driver_profile');
  }

  async trips(): Promise<RemoteTrip[]> {
    return (await this.rpc<RemoteTrip[] | null>('driver_trips')) ?? [];
  }

  private async rpc<T>(name: string): Promise<T> {
    const client = await this.client();
    let answer: { data: unknown; error: RpcError | null; status: number };
    try {
      answer = await client.rpc(name);
    } catch {
      throw new BackendError('unavailable');
    }
    if (answer.error) {
      throw new BackendError(rpcFailure(answer.error, answer.status));
    }
    return answer.data as T;
  }

  private client(): Promise<SupabaseClient> {
    const backend = this.config.backend;
    if (!backend) {
      return Promise.reject(new BackendError('unavailable'));
    }
    this.clientPromise ??= import('@supabase/supabase-js').then(({ createClient }) =>
      createClient(backend.supabaseUrl, backend.supabaseAnonKey, {
        auth: {
          storage: loginStorage,
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
        },
      }),
    );
    return this.clientPromise;
  }
}

/**
 * `42501` is how the database says "this login has no driver access" (revoked, driver inactive,
 * or no login at all). An expired or unknown token is the same to the driver: sign in again.
 */
function rpcFailure(error: RpcError, status: number): BackendFailure {
  if (error.code === '42501' || status === 401 || status === 403) {
    return 'noDriverAccess';
  }
  return 'unavailable';
}

function isRetryable(error: { name?: string; status?: number }): boolean {
  return (
    error.name === 'AuthRetryableFetchError' ||
    error.status === 0 ||
    (error.status ?? 0) >= 500 ||
    error.status === 429
  );
}
