import { TenantOwned } from './common';

export type TrailerType = 'flatbed' | 'container' | 'tanker' | 'curtainside' | 'refrigerated';

export interface Trailer extends TenantOwned {
  id: string;
  registration: string;
  type: TrailerType;
  axles: number;
  capacityTonnes: number;
}
