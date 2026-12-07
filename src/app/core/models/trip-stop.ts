import { IsoDateTime } from './common';

export type TripStopType = 'pickup' | 'delivery' | 'border' | 'fuel' | 'rest' | 'waypoint';
export type TripStopStatus = 'pending' | 'arrived' | 'departed' | 'skipped';

export interface TripStop {
  id: string;
  sequence: number;
  type: TripStopType;
  name: string;
  city: string;
  countryCode: string;
  plannedArrival: IsoDateTime | null;
  actualArrival: IsoDateTime | null;
  actualDeparture: IsoDateTime | null;
  status: TripStopStatus;
}
