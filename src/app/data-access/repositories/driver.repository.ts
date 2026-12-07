import { Driver } from '../../core/models/driver';
import { Organization } from '../../core/models/organization';

/** Read access to the signed-in driver's own profile and organisation. */
export abstract class DriverRepository {
  abstract getCurrentDriver(): Promise<Driver | null>;
  abstract getCurrentOrganization(): Promise<Organization | null>;
}
