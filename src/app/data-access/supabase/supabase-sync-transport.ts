import { inject, Injectable } from '@angular/core';
import { TranslationService } from '../../core/i18n/translation.service';
import { EventLocation } from '../../core/models/event-location';
import { SyncOperation } from '../../core/models/sync-operation';
import { TripEvent } from '../../core/models/trip-event';
import { TripTransitionPayload } from '../../core/models/trip-transition';
import { SyncSendResult, SyncTransport } from '../../core/sync/sync-transport';
import { BackendError, DriverBackend, RemoteOperation, RemoteTripAction } from './driver-backend';
import { withTimeout } from './live-data.service';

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
 * Sends the steps of a trip to `driver_apply_operation()`. The server applies each one once, in
 * order, and has the last word: a step that no longer fits the trip comes back as a conflict.
 */
@Injectable()
export class SupabaseSyncTransport extends SyncTransport {
  readonly kind = 'remote';
  private readonly backend = inject(DriverBackend);
  private readonly i18n = inject(TranslationService);

  async send(operation: SyncOperation): Promise<SyncSendResult> {
    const remote = this.toRemote(operation);
    if (!remote) {
      return {
        kind: 'rejected',
        code: 'notSupportedYet',
        message: 'The backend does not receive this yet.',
      };
    }
    try {
      const { result, code } = await withTimeout(this.backend.applyOperation(remote));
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
  if (location.description) {
    return location.description;
  }
  return location.source === 'device'
    ? `${location.position.latitude.toFixed(5)}, ${location.position.longitude.toFixed(5)}`
    : '';
}
