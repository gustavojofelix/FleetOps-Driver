import { Trailer } from '../../core/models/trailer';
import { Vehicle } from '../../core/models/vehicle';

/** Vehicles and trailers of the driver's organisation. */
export abstract class VehicleRepository {
  abstract getVehicle(id: string): Promise<Vehicle | null>;
  abstract getTrailer(id: string): Promise<Trailer | null>;
  abstract listVehicles(): Promise<Vehicle[]>;
}
