import { Injectable } from '@angular/core';
import { AuthOutcome, AuthRepository, PinChangeOutcome } from '../repositories/auth.repository';

interface DemoAccount {
  email: string;
  driverId: string;
  organizationId: string;
  /** SHA-256 of the documented demo password. Real passwords are never stored on the device. */
  passwordSha256: string;
}

/**
 * Demo-only authentication against documented fixture accounts.
 * NOT production authentication: the check runs entirely on the device.
 */
@Injectable()
export class MockAuthRepository extends AuthRepository {
  readonly provider = 'mock';
  private accounts: DemoAccount[] | null = null;

  async signIn(email: string, password: string): Promise<AuthOutcome> {
    const accounts = await this.loadAccounts();
    const account = accounts.find((candidate) => candidate.email === email.trim().toLowerCase());
    const hash = await sha256(password);
    // Compare even when the account is missing so timing does not reveal valid emails.
    const expected = account?.passwordSha256 ?? '0'.repeat(64);
    if (!account || !constantTimeEqual(hash, expected)) {
      return { ok: false, error: 'invalidCredentials' };
    }
    return { ok: true, driverId: account.driverId, organizationId: account.organizationId, mustChangePin: false };
  }

  async signOut(): Promise<void> {
    // Nothing to revoke for local demo sessions.
  }

  async hasLogin(): Promise<boolean> {
    return true;
  }

  async changePin(): Promise<PinChangeOutcome> {
    // Demo accounts share one documented password.
    return { ok: false, error: 'unavailable' };
  }

  private async loadAccounts(): Promise<DemoAccount[]> {
    this.accounts ??= (await import('../../../assets/data/demo-accounts.json')).default as DemoAccount[];
    return this.accounts;
  }
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
