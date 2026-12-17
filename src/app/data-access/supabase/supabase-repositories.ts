import { inject, Injectable } from '@angular/core';
import { APP_CONFIG } from '../../core/config/app-config';
import { Driver } from '../../core/models/driver';
import { Organization } from '../../core/models/organization';
import { SyncOperation } from '../../core/models/sync-operation';
import { Trip } from '../../core/models/trip';
import { Vehicle } from '../../core/models/vehicle';
import { SyncSendResult, SyncTransport } from '../../core/sync/sync-transport';
import { MockDriverRepository } from '../mock/mock-driver.repository';
import { MockTripRepository } from '../mock/mock-trip.repository';
import { MockVehicleRepository } from '../mock/mock-vehicle.repository';
import { AuthOutcome, AuthRepository, PinChangeOutcome } from '../repositories/auth.repository';
import { BackendError, DriverBackend } from './driver-backend';
import { LiveData } from './live-data.service';
import { isValidPin, loginAlias } from './login-alias';

/*
 * The repositories below read the local database exactly like the demo ones they extend; the
 * difference is where the records come from: `LiveData` copies them from the backend first.
 */

/** Sign-in with the phone number and PIN the company gave the driver ("Driver app access"). */
@Injectable()
export class SupabaseAuthRepository extends AuthRepository {
  readonly provider = 'supabase';
  private readonly backend = inject(DriverBackend);
  private readonly data = inject(LiveData);
  private readonly config = inject(APP_CONFIG);

  async signIn(phone: string, pin: string): Promise<AuthOutcome> {
    const email = loginAlias(phone, this.config.backend?.driverLoginDomain ?? '');
    if (!email || !pin) {
      return { ok: false, error: 'invalidCredentials' };
    }
    try {
      const { mustChangePin } = await this.backend.signIn(email, pin);
      const profile = await this.backend.profile();
      // Whatever another driver left on this phone goes before this one's data arrives.
      await this.data.clear();
      await this.data.storeProfile(profile);
      return {
        ok: true,
        driverId: profile.driver.id,
        organizationId: profile.driver.organizationId,
        mustChangePin,
      };
    } catch (error) {
      await this.backend.signOut();
      const failure = error instanceof BackendError ? error.failure : 'unavailable';
      return {
        ok: false,
        error:
          failure === 'invalidCredentials' || failure === 'noDriverAccess'
            ? failure
            : 'unavailable',
      };
    }
  }

  async signOut(): Promise<void> {
    await this.backend.signOut();
    await this.data.clear();
  }

  hasLogin(): Promise<boolean> {
    return this.backend.hasLogin();
  }

  async changePin(pin: string): Promise<PinChangeOutcome> {
    if (!isValidPin(pin)) {
      return { ok: false, error: 'rejected' };
    }
    try {
      await this.backend.changePin(pin);
      return { ok: true };
    } catch (error) {
      const failure = error instanceof BackendError ? error.failure : 'unavailable';
      return {
        ok: false,
        error: failure === 'samePin' || failure === 'rejected' ? failure : 'unavailable',
      };
    }
  }
}

@Injectable()
export class SupabaseDriverRepository extends MockDriverRepository {
  private readonly data = inject(LiveData);

  override async getCurrentDriver(): Promise<Driver | null> {
    await this.data.refreshProfile();
    return super.getCurrentDriver();
  }

  override async getCurrentOrganization(): Promise<Organization | null> {
    await this.data.refreshProfile();
    return super.getCurrentOrganization();
  }
}

@Injectable()
export class SupabaseVehicleRepository extends MockVehicleRepository {
  private readonly data = inject(LiveData);

  override async listVehicles(): Promise<Vehicle[]> {
    await this.data.refreshProfile();
    return super.listVehicles();
  }
}

@Injectable()
export class SupabaseTripRepository extends MockTripRepository {
  private readonly data = inject(LiveData);

  override async listMine(): Promise<Trip[]> {
    await this.data.refreshTrips();
    return super.listMine();
  }
}

/**
 * The backend has no endpoint for what a driver records yet. Nothing is queued while the app is
 * read-only; should an operation exist anyway it is kept, never reported as sent.
 */
@Injectable()
export class PendingSyncTransport extends SyncTransport {
  readonly kind = 'remote';

  async send(operation: SyncOperation): Promise<SyncSendResult> {
    void operation;
    return {
      kind: 'retryable',
      code: 'notSupportedYet',
      message: 'The backend does not accept driver records yet.',
    };
  }
}
