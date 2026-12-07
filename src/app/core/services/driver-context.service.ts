import { computed, inject, Injectable, signal } from '@angular/core';
import { DriverRepository } from '../../data-access/repositories/driver.repository';
import { VehicleRepository } from '../../data-access/repositories/vehicle.repository';
import { Driver } from '../models/driver';
import { Organization } from '../models/organization';
import { Trailer } from '../models/trailer';
import { Vehicle } from '../models/vehicle';

/** The signed-in driver, their organisation and assigned equipment. */
@Injectable({ providedIn: 'root' })
export class DriverContextService {
  private readonly drivers = inject(DriverRepository);
  private readonly vehicles = inject(VehicleRepository);

  readonly driver = signal<Driver | null>(null);
  readonly organization = signal<Organization | null>(null);
  readonly vehicle = signal<Vehicle | null>(null);
  readonly trailer = signal<Trailer | null>(null);
  /** Organisation vehicles by ID, for showing registrations on trip and expense cards. */
  readonly fleet = signal<ReadonlyMap<string, Vehicle>>(new Map());
  readonly firstName = computed(() => this.driver()?.preferredName ?? '');

  async load(): Promise<void> {
    const [driver, organization, vehicles] = await Promise.all([
      this.drivers.getCurrentDriver(),
      this.drivers.getCurrentOrganization(),
      this.vehicles.listVehicles(),
    ]);
    this.driver.set(driver);
    this.organization.set(organization);
    this.fleet.set(new Map(vehicles.map((vehicle) => [vehicle.id, vehicle])));
    this.vehicle.set(driver?.assignedVehicleId ? await this.vehicles.getVehicle(driver.assignedVehicleId) : null);
    this.trailer.set(driver?.assignedTrailerId ? await this.vehicles.getTrailer(driver.assignedTrailerId) : null);
  }

  reset(): void {
    this.driver.set(null);
    this.organization.set(null);
    this.vehicle.set(null);
    this.trailer.set(null);
    this.fleet.set(new Map());
  }

  registrationOf(vehicleId: string): string | null {
    return this.fleet().get(vehicleId)?.registration ?? null;
  }
}
