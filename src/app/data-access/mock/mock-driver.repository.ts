import { inject, Injectable } from '@angular/core';
import { SessionStore } from '../../core/auth/session-store';
import { Driver } from '../../core/models/driver';
import { Organization } from '../../core/models/organization';
import { LocalDatabase } from '../../core/storage/local-database';
import { DriverRepository } from '../repositories/driver.repository';
import { isValidRecord } from '../../core/storage/record-guards';

@Injectable()
export class MockDriverRepository extends DriverRepository {
  private readonly db = inject(LocalDatabase);
  private readonly sessions = inject(SessionStore);

  async getCurrentDriver(): Promise<Driver | null> {
    const session = this.sessions.require();
    const driver = await this.db.get('drivers', session.driverId);
    return isValidRecord('drivers', driver) && driver.organizationId === session.organizationId ? driver : null;
  }

  async getCurrentOrganization(): Promise<Organization | null> {
    const session = this.sessions.require();
    const organization = await this.db.get('organizations', session.organizationId);
    return isValidRecord('organizations', organization) ? organization : null;
  }
}
