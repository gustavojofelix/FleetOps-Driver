import { DeliveryConfirmation } from '../../core/models/delivery-confirmation';

export abstract class DeliveryRepository {
  abstract listMine(): Promise<DeliveryConfirmation[]>;
  abstract listForTrip(tripId: string): Promise<DeliveryConfirmation[]>;
  abstract save(delivery: DeliveryConfirmation, expectedVersion: number | null): Promise<DeliveryConfirmation>;
}
