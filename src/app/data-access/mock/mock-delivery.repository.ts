import { inject, Injectable } from '@angular/core';
import { SessionStore } from '../../core/auth/session-store';
import { DeliveryConfirmation } from '../../core/models/delivery-confirmation';
import { LocalDatabase } from '../../core/storage/local-database';
import { DeliveryRepository } from '../repositories/delivery.repository';
import { ScopedCollection } from './scoped-collection';

@Injectable()
export class MockDeliveryRepository extends DeliveryRepository {
  private readonly deliveries = new ScopedCollection(
    inject(LocalDatabase),
    inject(SessionStore),
    'deliveries',
    (delivery, session) => delivery.driverId === session.driverId,
  );

  async listMine(): Promise<DeliveryConfirmation[]> {
    return (await this.deliveries.list()).sort((a, b) => b.deliveredAt.localeCompare(a.deliveredAt));
  }

  async listForTrip(tripId: string): Promise<DeliveryConfirmation[]> {
    return (await this.listMine()).filter((delivery) => delivery.tripId === tripId);
  }

  save(delivery: DeliveryConfirmation, expectedVersion: number | null): Promise<DeliveryConfirmation> {
    return this.deliveries.saveVersioned(delivery, expectedVersion);
  }
}
