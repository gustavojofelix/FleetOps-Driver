import { inject, Injectable } from '@angular/core';
import { TranslationService } from '../../core/i18n/translation.service';
import { DeliveryConfirmation } from '../../core/models/delivery-confirmation';
import { EventLocation } from '../../core/models/event-location';
import { Expense } from '../../core/models/expense';
import { SyncOperation } from '../../core/models/sync-operation';
import { TripEvent } from '../../core/models/trip-event';
import { TripTransitionPayload } from '../../core/models/trip-transition';
import { AttachmentStore } from '../../core/storage/attachment-store';
import { SyncSendResult, SyncTransport } from '../../core/sync/sync-transport';
import {
  BackendError,
  DriverBackend,
  RemoteOperation,
  RemoteOperationAnswer,
  RemoteTripAction,
} from './driver-backend';
import { withTimeout } from './live-data.service';
import { deliveryFilePath, deliveryFiles, receiptFileName, receiptPath, toRemoteDelivery, toRemoteExpense } from './remote-mapping';

/** A photo over a weak mobile signal. Afterwards it is tried again from the start. */
const UPLOAD_TIMEOUT_MS = 120_000;

/** The app's trip actions as the backend names them. What is missing here has no endpoint yet. */
const REMOTE_ACTION: Record<string, RemoteTripAction | undefined> = {
  accept: 'accept',
  requestDecline: 'decline',
  markReady: 'ready',
  depart: 'depart',
  reportDelay: 'delay',
  resume: 'resume',
  arrive: 'arrive',
  confirmDelivery: 'deliver',
  complete: 'complete',
};

/**
 * Sends the steps of a trip to `driver_apply_operation()`, proof of delivery to
 * `driver_submit_delivery()` and expenses to `driver_submit_expense()`. The server applies each one once and has the last word: a step that
 * no longer fits the trip, or a correction of an approved expense, comes back as a conflict.
 */
@Injectable()
export class SupabaseSyncTransport extends SyncTransport {
  readonly kind = 'remote';
  private readonly backend = inject(DriverBackend);
  private readonly attachments = inject(AttachmentStore);
  private readonly i18n = inject(TranslationService);

  async send(operation: SyncOperation): Promise<SyncSendResult> {
    const request = this.request(operation);
    if (!request) {
      return {
        kind: 'rejected',
        code: 'notSupportedYet',
        message: 'The backend does not receive this yet.',
      };
    }
    try {
      const { result, code } = await request();
      const message = code ?? result;
      switch (result) {
        case 'accepted':
          return { kind: 'accepted', serverVersion: null };
        case 'duplicate':
          return { kind: 'duplicate' };
        case 'conflict':
          return { kind: 'conflict', serverVersion: null, code, message };
        case 'rejected':
          return { kind: 'rejected', code: code ?? 'invalidOperation', message };
        default:
          return { kind: 'retryable', code: code ?? 'unavailable', message };
      }
    } catch (error) {
      const failure = error instanceof BackendError ? error.failure : 'unavailable';
      return failure === 'rejected'
        ? { kind: 'rejected', code: 'invalidOperation', message: failure }
        : // Also when the login is refused: the step is sent after the driver signs in again.
          { kind: 'retryable', code: failure, message: failure };
    }
  }

  private request(operation: SyncOperation): (() => Promise<RemoteOperationAnswer>) | null {
    if (operation.entityType === 'expense') {
      return () => this.sendExpense(operation.payload as Expense, operation.id);
    }
    if (operation.entityType === 'delivery') {
      return () => this.sendDelivery(operation.payload as DeliveryConfirmation);
    }
    if (
      operation.operationType === 'transition' &&
      (operation.payload as TripTransitionPayload).action === 'recordFailedDelivery'
    ) {
      // Nothing to send twice: the failed delivery itself puts it in the timeline and tells dispatch.
      return async () => ({ result: 'accepted' });
    }
    const step = this.toRemote(operation);
    return step && (() => withTimeout(this.backend.applyOperation(step)));
  }

  /**
   * The record, its receipt, and the word that the receipt is there. Sent again from the start
   * after a failure: the server recognises what it already has.
   */
  private async sendExpense(expense: Expense, operationId: string): Promise<RemoteOperationAnswer> {
    const submission = toRemoteExpense(expense, operationId);
    if (!submission) {
      return { result: 'rejected', code: 'invalidOperation' };
    }
    const answer = await withTimeout(this.backend.submitExpense(submission));
    const { receipt } = expense;
    const fileName = receiptFileName(receipt);
    if (
      (answer.result !== 'accepted' && answer.result !== 'duplicate') ||
      !receipt ||
      !fileName ||
      receipt.storage === 'remote' ||
      answer.receiptFileName === fileName
    ) {
      return answer;
    }
    const file = await this.attachments.read(receipt);
    if (!file) {
      // The photo is gone from the phone: the expense counts without it.
      return answer;
    }
    await withTimeout(
      this.backend.uploadFile(receiptPath(expense, fileName), file),
      UPLOAD_TIMEOUT_MS,
    );
    const confirmed = await withTimeout(this.backend.confirmReceipt(submission.id, fileName));
    return confirmed.result === 'accepted' ? answer : confirmed;
  }

  /**
   * The record, then each file and the word that it is there, so the office sees what has arrived
   * even if the signal goes in between. Sent again, only what is missing is uploaded.
   */
  private async sendDelivery(delivery: DeliveryConfirmation): Promise<RemoteOperationAnswer> {
    const submission = toRemoteDelivery(delivery, placeAndPosition(delivery.location));
    if (!submission) {
      return { result: 'rejected', code: 'invalidOperation' };
    }
    const answer = await withTimeout(this.backend.submitDelivery(submission));
    if (answer.result !== 'accepted' && answer.result !== 'duplicate') {
      return answer;
    }
    for (const { name, file } of deliveryFiles(delivery)) {
      // A file that is gone from the phone must not keep the others back.
      const blob = answer.receivedFiles?.includes(name) ? null : await this.attachments.read(file);
      if (blob) {
        await withTimeout(this.backend.uploadFile(deliveryFilePath(delivery, name), blob), UPLOAD_TIMEOUT_MS);
        const confirmed = await withTimeout(this.backend.confirmDeliveryFiles(submission.id));
        if (confirmed.result !== 'accepted') {
          return confirmed;
        }
      }
    }
    return answer;
  }

  private toRemote(operation: SyncOperation): RemoteOperation | null {
    if (operation.entityType !== 'trip' || operation.operationType !== 'transition') {
      return null;
    }
    const { action, event, trip } = operation.payload as TripTransitionPayload;
    const remoteAction = REMOTE_ACTION[action];
    if (!remoteAction) {
      return null;
    }
    const note = this.note(remoteAction, event);
    const location = locationText(event.location);
    return {
      id: operation.id,
      tripId: operation.entityId,
      action: remoteAction,
      occurredAt: event.occurredAt,
      ...(note && { note }),
      ...(location && { location }),
      ...(remoteAction === 'complete' &&
        trip.endOdometerKm !== null && { endOdometerKm: trip.endOdometerKm }),
    };
  }

  /** Dispatch reads one line of text: the reason chosen, what the driver wrote, the estimate. */
  private note(action: RemoteTripAction, event: TripEvent): string {
    const reasons =
      action === 'decline'
        ? 'trips.decline.reasons'
        : action === 'delay'
          ? 'trips.delayReasons'
          : null;
    // "Other" says nothing next to the driver's own words.
    const reason =
      reasons && event.reasonCode && !(event.reasonCode === 'other' && event.note)
        ? this.i18n.translate(`${reasons}.${event.reasonCode}`)
        : null;
    const estimate = event.expectedDelayMinutes
      ? `(${this.i18n.t('trips.delay.estimate', { minutes: event.expectedDelayMinutes })})`
      : null;
    return [[reason, event.note].filter(Boolean).join(' — '), estimate].filter(Boolean).join(' ');
  }
}

function locationText(location: EventLocation): string {
  if (location.source === 'none') {
    return '';
  }
  return location.description || coordinates(location);
}

/** As evidence the position counts too, next to what the driver wrote. */
function placeAndPosition(location: EventLocation): string {
  const position = coordinates(location);
  const text = locationText(location);
  return position && text !== position ? `${text} (${position})` : text;
}

function coordinates(location: EventLocation): string {
  return location.source === 'device'
    ? `${location.position.latitude.toFixed(5)}, ${location.position.longitude.toFixed(5)}`
    : '';
}
