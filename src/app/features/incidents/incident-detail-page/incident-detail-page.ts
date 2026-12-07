import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IncidentService } from '../../../core/domain/incident.service';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { Incident } from '../../../core/models/incident';
import { ConnectivityService } from '../../../core/services/connectivity.service';
import { DriverContextService } from '../../../core/services/driver-context.service';
import { TripStore } from '../../../core/services/trip-store.service';
import { SyncQueueService } from '../../../core/sync/sync-queue.service';
import { EmergencyContactCard } from '../../../shared/components/emergency-contact-card/emergency-contact-card';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { Icon } from '../../../shared/components/icon/icon';
import { PhotoAttachment } from '../../../shared/components/photo-attachment/photo-attachment';
import { SyncStateBadge } from '../../../shared/components/sync-state-badge/sync-state-badge';
import { AppDatePipe, AppNumberPipe } from '../../../shared/pipes/format.pipes';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-incident-detail-page',
  imports: [RouterLink, Icon, EmptyState, SyncStateBadge, PhotoAttachment, EmergencyContactCard, TranslatePipe, AppDatePipe, AppNumberPipe],
  templateUrl: './incident-detail-page.html',
  styleUrl: './incident-detail-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IncidentDetailPage {
  private readonly incidents = inject(IncidentService);
  private readonly trips = inject(TripStore);
  private readonly queue = inject(SyncQueueService);
  protected readonly connectivity = inject(ConnectivityService);
  protected readonly context = inject(DriverContextService);

  readonly incidentId = input.required<string>();

  protected readonly incident = computed(() => this.incidents.incidents().find((i) => i.id === this.incidentId()) ?? null);
  protected readonly trip = computed(() => {
    const tripId = this.incident()?.tripId;
    return tripId ? this.trips.byId(tripId) : null;
  });
  /** Not yet received by operations: still queued on this device. */
  protected readonly notDelivered = computed(() => {
    const state = this.queue.stateFor('incident', this.incidentId());
    return state === 'pending' || state === 'failed' || state === 'conflict';
  });

  protected typeKey(incident: Incident): TranslationKey {
    return `incidents.types.${incident.type}`;
  }

  protected severityKey(incident: Incident): TranslationKey {
    return `incidents.severities.${incident.severity}`;
  }

  protected statusKey(incident: Incident): TranslationKey {
    return `incidents.status.${incident.status}`;
  }
}
