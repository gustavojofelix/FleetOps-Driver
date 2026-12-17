import { IsoDate, TenantOwned } from './common';

export interface DriverLicence {
  number: string;
  categories: string[];
  issuingCountry: string;
  issuedOn: IsoDate | null;
  expiresOn: IsoDate | null;
}

export interface Driver extends TenantOwned {
  id: string;
  employeeNumber: string;
  fullName: string;
  preferredName: string;
  /** Masked in fixtures; never logged. */
  phone: string;
  email: string;
  homeDepot: string;
  licence: DriverLicence;
  assignedVehicleId: string | null;
  assignedTrailerId: string | null;
}
