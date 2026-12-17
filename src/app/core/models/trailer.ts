import { TenantOwned } from './common';

export type TrailerType = 'flatbed' | 'container' | 'tanker' | 'curtainside' | 'refrigerated' | 'lowbed' | 'tipper';

export interface Trailer extends TenantOwned {
  id: string;
  registration: string;
  type: TrailerType;
  axles: number | null;
  capacityTonnes: number;
}
