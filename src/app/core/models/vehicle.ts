import { TenantOwned } from './common';

export type VehicleType = 'tractor' | 'rigid';

export interface Vehicle extends TenantOwned {
  id: string;
  registration: string;
  fleetNumber: string;
  make: string;
  model: string;
  year: number | null;
  type: VehicleType;
  fuelTankLitres: number;
  lastKnownOdometerKm: number | null;
}
