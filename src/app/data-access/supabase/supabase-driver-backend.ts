import { inject, Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import type { SupabaseClient } from '@supabase/supabase-js';
import { APP_CONFIG } from '../../core/config/app-config';
import {
  BackendError,
  BackendFailure,
  DriverBackend,
  RemoteDelivery,
  RemoteDeliverySubmission,
  RemoteDocument,
  RemoteExpense,
  RemoteExpenseAnswer,
  RemoteExpenseSubmission,
  RemoteIncident,
  RemoteIncidentSubmission,
  RemoteInspection,
  RemoteInspectionSubmission,
  RemoteNotification,
  RemoteOperation,
  RemoteOperationAnswer,
  RemotePosition,
  RemoteProfile,
  RemoteRecordAnswer,
  RemoteReportKind,
  RemoteTrip,
} from './driver-backend';

/** Where the Supabase client keeps the login: app-private preferences, like the session pointer. */
const loginStorage = {
  getItem: async (key: string): Promise<string | null> => (await Preferences.get({ key })).value,
  setItem: (key: string, value: string): Promise<void> => Preferences.set({ key, value }),
  removeItem: (key: string): Promise<void> => Preferences.remove({ key }),
};

const BUCKET = 'files';
const FILE_URL_SECONDS = 10 * 60;

interface RpcError {
  code?: string;
  message?: string;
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

  applyOperation(operation: RemoteOperation): Promise<RemoteOperationAnswer> {
    return this.rpc<RemoteOperationAnswer>('driver_apply_operation', { p_operation: operation });
  }

  async expenses(): Promise<RemoteExpense[]> {
    return (await this.rpc<RemoteExpense[] | null>('driver_expenses')) ?? [];
  }

  submitExpense(expense: RemoteExpenseSubmission): Promise<RemoteExpenseAnswer> {
    return this.rpc<RemoteExpenseAnswer>('driver_submit_expense', { p_expense: expense });
  }

  confirmReceipt(expenseId: string, fileName: string): Promise<RemoteOperationAnswer> {
    return this.rpc<RemoteOperationAnswer>('driver_confirm_receipt', {
      p_id: expenseId,
      p_file_name: fileName,
    });
  }

  async deliveries(): Promise<RemoteDelivery[]> {
    return (await this.rpc<RemoteDelivery[] | null>('driver_deliveries')) ?? [];
  }

  submitDelivery(delivery: RemoteDeliverySubmission): Promise<RemoteRecordAnswer> {
    return this.rpc<RemoteRecordAnswer>('driver_submit_delivery', { p_delivery: delivery });
  }

  confirmDeliveryFiles(deliveryId: string): Promise<RemoteRecordAnswer> {
    return this.rpc<RemoteRecordAnswer>('driver_confirm_delivery_files', { p_id: deliveryId });
  }

  async incidents(): Promise<RemoteIncident[]> {
    return (await this.rpc<RemoteIncident[] | null>('driver_incidents')) ?? [];
  }

  submitIncident(incident: RemoteIncidentSubmission): Promise<RemoteRecordAnswer> {
    return this.rpc<RemoteRecordAnswer>('driver_submit_incident', { p_incident: incident });
  }

  submitPosition(position: RemotePosition): Promise<RemoteOperationAnswer> {
    return this.rpc<RemoteOperationAnswer>('driver_submit_position', { p_position: position });
  }

  async inspections(): Promise<RemoteInspection[]> {
    return (await this.rpc<RemoteInspection[] | null>('driver_inspections')) ?? [];
  }

  submitInspection(inspection: RemoteInspectionSubmission): Promise<RemoteRecordAnswer> {
    return this.rpc<RemoteRecordAnswer>('driver_submit_inspection', { p_inspection: inspection });
  }

  confirmReportFiles(kind: RemoteReportKind, id: string): Promise<RemoteRecordAnswer> {
    return this.rpc<RemoteRecordAnswer>('driver_confirm_report_files', { p_kind: kind, p_id: id });
  }

  async documents(): Promise<RemoteDocument[]> {
    return (await this.rpc<RemoteDocument[] | null>('driver_documents')) ?? [];
  }

  async notifications(): Promise<RemoteNotification[]> {
    return (await this.rpc<RemoteNotification[] | null>('driver_inbox')) ?? [];
  }

  markNotificationsRead(ids: readonly string[]): Promise<void> {
    return this.rpc<void>('driver_mark_notifications_read', { p_ids: ids });
  }

  registerDevice(token: string, language: 'pt' | 'en'): Promise<void> {
    return this.rpc<void>('driver_register_device', {
      p_token: token,
      p_platform: Capacitor.getPlatform(),
      p_language: language,
    });
  }

  unregisterDevice(token: string): Promise<void> {
    return this.rpc<void>('driver_unregister_device', { p_token: token });
  }

  async uploadFile(path: string, file: Blob): Promise<void> {
    const client = await this.client();
    const { error } = await client.storage
      .from(BUCKET)
      .upload(path, file, { contentType: file.type || 'image/jpeg' })
      .catch(() => ({ error: new Error('unavailable') }));
    if (error && !isAlreadyStored(error)) {
      // Whatever the reason, the record is safe with the office and the photo on the phone.
      throw new BackendError('unavailable');
    }
  }

  async fileUrl(path: string): Promise<string | null> {
    try {
      const client = await this.client();
      const { data } = await client.storage.from(BUCKET).createSignedUrl(path, FILE_URL_SECONDS);
      return data?.signedUrl ?? null;
    } catch {
      return null;
    }
  }

  async downloadFile(path: string): Promise<Blob | null> {
    try {
      const client = await this.client();
      return (await client.storage.from(BUCKET).download(path)).data;
    } catch {
      return null;
    }
  }

  private async rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
    const client = await this.client();
    let answer: { data: unknown; error: RpcError | null; status: number };
    try {
      answer = await client.rpc(name, args);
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
 * `42501` with its own message is how the functions say "this login has no driver access" (revoked
 * or driver inactive). Any other refusal of the login means it is no longer good. The difference
 * matters: only the first one wipes what has not been sent yet.
 */
export function rpcFailure(error: RpcError, status: number): BackendFailure {
  if (error.code === '42501' && error.message?.includes('no driver access')) {
    return 'noDriverAccess';
  }
  if (error.code === '42501' || status === 401 || status === 403) {
    return 'loginExpired';
  }
  // Data the database cannot take (22: malformed value, 23: constraint, P0001: a rule).
  if (/^(22|23)/.test(error.code ?? '') || error.code === 'P0001') {
    return 'rejected';
  }
  return 'unavailable';
}

/** The upload arrived before, but its answer did not. Storage says so with a 409 in the body. */
export function isAlreadyStored(error: { message?: string; statusCode?: unknown }): boolean {
  return String(error.statusCode) === '409' || /already exists/i.test(error.message ?? '');
}

function isRetryable(error: { name?: string; status?: number }): boolean {
  return (
    error.name === 'AuthRetryableFetchError' ||
    error.status === 0 ||
    (error.status ?? 0) >= 500 ||
    error.status === 429
  );
}
