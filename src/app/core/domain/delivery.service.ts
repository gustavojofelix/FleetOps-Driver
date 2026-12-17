import { inject, Injectable } from '@angular/core';
import { DeliveryRepository } from '../../data-access/repositories/delivery.repository';
import { TripRepository } from '../../data-access/repositories/trip.repository';
import { DomainRuleError } from '../../shared/utils/errors';
import { newId } from '../../shared/utils/id';
import { SessionStore } from '../auth/session-store';
import { APP_CONFIG } from '../config/app-config';
import { TripLocationService } from '../gps/trip-location.service';
import { AttachmentRef } from '../models/attachment-ref';
import { DeliveryConfirmation } from '../models/delivery-confirmation';
import { DeliveryLine } from '../models/delivery-line';
import { Trip } from '../models/trip';
import { Clock } from '../services/clock';
import { SyncQueueService } from '../sync/sync-queue.service';
import { DeliveryInput, validateDelivery } from './delivery-rules';
import { TripWorkflowService } from './trip-workflow.service';

export interface DeliverySubmission extends DeliveryInput {
  receiverRole: string;
  signature: AttachmentRef | null;
  photos: AttachmentRef[];
  locationNote: string;
}

@Injectable({ providedIn: 'root' })
export class DeliveryService {
  private readonly repository = inject(DeliveryRepository);
  private readonly trips = inject(TripRepository);
  private readonly workflow = inject(TripWorkflowService);
  private readonly location = inject(TripLocationService);
  private readonly queue = inject(SyncQueueService);
  private readonly sessions = inject(SessionStore);
  private readonly clock = inject(Clock);
  private readonly config = inject(APP_CONFIG);

  listForTrip(tripId: string): Promise<DeliveryConfirmation[]> {
    return this.repository.listForTrip(tripId);
  }

  /** At the destination, or afterwards when dispatch marked the trip as delivered without a proof. */
  async canRecord(trip: Trip): Promise<boolean> {
    return trip.status === 'arrived' || (trip.status === 'delivered' && !isReceived((await this.listForTrip(trip.id))[0]));
  }

  /** Expected quantities come from the trip's cargo lines. */
  initialLines(trip: Trip): DeliveryLine[] {
    return trip.cargo.lines.map((line) => ({
      cargoLineId: line.id,
      description: line.description,
      unit: line.unit,
      expectedQuantity: line.quantity,
      deliveredQuantity: line.quantity,
      damagedQuantity: 0,
      remarks: '',
    }));
  }

  /** Saves proof of delivery locally, queues it, then applies the matching trip transition. */
  async submit(shown: Trip, input: DeliverySubmission): Promise<DeliveryConfirmation> {
    // Dispatch may have changed the trip while the form was open.
    const trip = (await this.trips.getById(shown.id)) ?? shown;
    if (!(await this.canRecord(trip))) {
      throw new DomainRuleError(['invalidStatus']);
    }
    // An empty signature canvas never produces an attachment, so `hasSignature` reflects real evidence.
    const issues = validateDelivery({ ...input, hasSignature: input.signature !== null }, this.config.trip.requireDeliverySignature);
    if (issues.length) {
      throw new DomainRuleError(issues.map((issue) => issue.code));
    }
    const session = this.sessions.require();
    const now = this.clock.nowIso();
    const destination = trip.stops[trip.stops.length - 1];
    const delivery: DeliveryConfirmation = {
      id: newId('dlv'),
      organizationId: session.organizationId,
      tripId: trip.id,
      stopId: destination.id,
      driverId: session.driverId,
      outcome: input.outcome,
      receiverName: input.receiverName.trim(),
      receiverRole: input.receiverRole.trim(),
      deliveredAt: now,
      notes: input.notes.trim(),
      lines: input.outcome === 'failed' ? input.lines.map((line) => ({ ...line, deliveredQuantity: 0 })) : input.lines,
      failureReason: input.outcome === 'failed' ? input.failureReason : null,
      signature: input.signature,
      photos: input.photos,
      location: await this.location.captureForEvent(input.locationNote),
      createdAt: now,
      updatedAt: now,
      version: 0,
    };
    const saved = await this.repository.save(delivery, null);
    await this.queue.enqueue({ entityType: 'delivery', entityId: saved.id, operationType: 'create', payload: saved, baseVersion: null, operationId: `op-${saved.id}` });

    if (trip.status === 'delivered') {
      return saved;
    }
    await this.workflow.perform(trip.id, saved.outcome === 'failed' ? 'recordFailedDelivery' : 'confirmDelivery', {
      relatedEntityId: saved.id,
      reasonCode: saved.failureReason,
      note: saved.notes || null,
      locationNote: input.locationNote,
    });
    return saved;
  }
}

/** Whether the goods were handed over, in full or in part. */
export function isReceived(delivery: DeliveryConfirmation | null | undefined): boolean {
  return !!delivery && delivery.outcome !== 'failed';
}
