import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AiAssistantService } from '../../../core/ai/ai-assistant.service';
import { APP_CONFIG } from '../../../core/config/app-config';
import { DocumentService } from '../../../core/domain/document.service';
import { ExpenseService } from '../../../core/domain/expense.service';
import { TripInspectionState } from '../../../core/domain/inspection-rules';
import { TransitionContext } from '../../../core/domain/trip-state-machine';
import { TripWorkflowService } from '../../../core/domain/trip-workflow.service';
import { LocaleFormatService } from '../../../core/i18n/locale-format.service';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { TranslationService } from '../../../core/i18n/translation.service';
import { DeliveryConfirmation } from '../../../core/models/delivery-confirmation';
import { Trailer } from '../../../core/models/trailer';
import { Trip } from '../../../core/models/trip';
import { TripEvent, TripEventType } from '../../../core/models/trip-event';
import { ON_ROAD_TRIP_STATUSES } from '../../../core/models/trip-status';
import { TripTransitionPayload } from '../../../core/models/trip-transition';
import { TripStop, TripStopType } from '../../../core/models/trip-stop';
import { Vehicle } from '../../../core/models/vehicle';
import { TripStore } from '../../../core/services/trip-store.service';
import { SyncQueueService } from '../../../core/sync/sync-queue.service';
import { DeliveryRepository } from '../../../data-access/repositories/delivery.repository';
import { TripRepository } from '../../../data-access/repositories/trip.repository';
import { VehicleRepository } from '../../../data-access/repositories/vehicle.repository';
import { DocumentExpiryCard } from '../../../shared/components/document-expiry-card/document-expiry-card';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { GpsStatusCard } from '../../../shared/components/gps-status-card/gps-status-card';
import { Icon } from '../../../shared/components/icon/icon';
import { LoadingState } from '../../../shared/components/loading-state/loading-state';
import { PhotoAttachment } from '../../../shared/components/photo-attachment/photo-attachment';
import { StatusTimeline, TimelineItem, TimelineState } from '../../../shared/components/status-timeline/status-timeline';
import { SyncStateBadge } from '../../../shared/components/sync-state-badge/sync-state-badge';
import { TripStatusBadge } from '../../../shared/components/trip-status-badge/trip-status-badge';
import { AppIconName } from '../../../shared/icons';
import { AppDatePipe, AppNumberPipe, MoneyPipe } from '../../../shared/pipes/format.pipes';
import { TranslateDynamicPipe, TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { syncProblemKey } from '../../../shared/utils/sync-problem';
import { sumByCurrency } from '../../../shared/utils/money';
import { TripActionPanel } from '../components/trip-action-panel/trip-action-panel';

const STOP_ICONS: Record<TripStopType, AppIconName> = {
  pickup: 'package',
  delivery: 'flag',
  border: 'milestone',
  fuel: 'fuel',
  rest: 'clock',
  waypoint: 'mapPin',
};

/** City and country of a stop, without repeating a name the title already shows. */
function stopPlace(stop: TripStop): string {
  const city = stop.city === stop.name ? '' : stop.city;
  return stop.countryCode ? `${city} (${stop.countryCode})`.trim() : city;
}

const EVENT_ICONS: Partial<Record<TripEventType, AppIconName>> = {
  accepted: 'badgeCheck',
  declineRequested: 'ban',
  inspectionSubmitted: 'inspection',
  inspectionFailed: 'shieldAlert',
  inspectionOverride: 'shieldAlert',
  readyToDepart: 'check',
  departed: 'play',
  stopArrived: 'mapPin',
  stopDeparted: 'play',
  delayReported: 'hourglass',
  resumed: 'play',
  incidentReported: 'siren',
  arrived: 'flag',
  delivered: 'package',
  deliveryFailed: 'fail',
  completed: 'checkCheck',
  cancelled: 'ban',
};

@Component({
  selector: 'app-trip-details-page',
  imports: [
    RouterLink,
    Icon,
    TripStatusBadge,
    SyncStateBadge,
    StatusTimeline,
    GpsStatusCard,
    PhotoAttachment,
    TripActionPanel,
    DocumentExpiryCard,
    LoadingState,
    EmptyState,
    TranslatePipe,
    TranslateDynamicPipe,
    AppDatePipe,
    AppNumberPipe,
    MoneyPipe,
  ],
  templateUrl: './trip-details-page.html',
  styleUrl: './trip-details-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TripDetailsPage {
  private readonly trips = inject(TripRepository);
  private readonly vehicles = inject(VehicleRepository);
  private readonly deliveries = inject(DeliveryRepository);
  private readonly workflow = inject(TripWorkflowService);
  private readonly store = inject(TripStore);
  private readonly i18n = inject(TranslationService);
  private readonly format = inject(LocaleFormatService);
  private readonly expenseService = inject(ExpenseService);
  private readonly documentService = inject(DocumentService);
  private readonly queue = inject(SyncQueueService);
  protected readonly ai = inject(AiAssistantService);
  protected readonly features = inject(APP_CONFIG).features;

  readonly tripId = input.required<string>();

  protected readonly loading = signal(true);
  protected readonly notFound = signal(false);
  protected readonly trip = signal<Trip | null>(null);
  protected readonly context = signal<TransitionContext | null>(null);
  protected readonly inspection = signal<TripInspectionState | null>(null);
  protected readonly events = signal<TripEvent[]>([]);
  protected readonly delivery = signal<DeliveryConfirmation | null>(null);
  protected readonly deliveryFiles = computed(() => {
    const delivery = this.delivery();
    return delivery ? [...(delivery.signature ? [delivery.signature] : []), ...delivery.photos] : [];
  });
  protected readonly vehicle = signal<Vehicle | null>(null);
  protected readonly trailer = signal<Trailer | null>(null);

  protected readonly onRoad = computed(() => {
    const trip = this.trip();
    return trip !== null && ON_ROAD_TRIP_STATUSES.includes(trip.status) && trip.status !== 'delivered';
  });

  protected readonly stopItems = computed<TimelineItem[]>(() => {
    const trip = this.trip();
    if (!trip) {
      return [];
    }
    return trip.stops.map((stop) => {
      const state: TimelineState =
        stop.status === 'departed' ? 'done' : stop.status === 'arrived' ? 'current' : stop.status === 'skipped' ? 'skipped' : 'pending';
      const planned = stop.plannedArrival ? this.i18n.t('trips.stops.planned', { time: this.format.date(stop.plannedArrival, 'dateTimeShort') }) : this.i18n.t('common.notPlanned');
      const actual = stop.actualArrival ? this.i18n.t('trips.stops.actual', { time: this.format.date(stop.actualArrival, 'dateTimeShort') }) : null;
      return {
        id: stop.id,
        icon: STOP_ICONS[stop.type],
        title: stop.name,
        subtitle: [this.i18n.translate(`trips.stopTypes.${stop.type}`), stopPlace(stop)].filter(Boolean).join(' · '),
        meta: actual ? `${planned} · ${actual}` : planned,
        state,
        stateLabel: this.i18n.translate(`trips.stopStatus.${stop.status}`),
      };
    });
  });

  /** Steps of this trip the server refused, until the driver dismisses them in the sync centre. */
  protected readonly refusedOps = computed(() => {
    const id = this.tripId();
    return this.queue
      .operations()
      .filter((op) => op.entityId === id && op.operationType === 'transition' && (op.status === 'conflict' || op.status === 'rejected'));
  });
  protected readonly refusal = computed(() => this.refusedOps()[0]?.error?.code ?? null);

  protected readonly eventItems = computed<TimelineItem[]>(() =>
    [...this.events()].reverse().map((event) => {
      const location =
        event.location.source === 'device'
          ? this.i18n.t('trips.events.locationGps', { accuracy: this.format.number(event.location.position.accuracyMeters) })
          : event.location.source === 'manual'
            ? this.i18n.t('trips.events.locationManual', { description: event.location.description })
            : null;
      const reason = event.reasonCode && this.i18n.has(`trips.delayReasons.${event.reasonCode}`) ? this.i18n.translate(`trips.delayReasons.${event.reasonCode}`) : null;
      const refused = this.refusedOps().some((op) => (op.payload as TripTransitionPayload).event?.id === event.id);
      return {
        id: event.id,
        icon: EVENT_ICONS[event.type] ?? 'dot',
        title: this.i18n.translate(`trips.events.types.${event.type}`),
        subtitle: [refused ? this.i18n.t('trips.events.refused') : null, reason, event.note].filter(Boolean).join(' — ') || null,
        meta: [this.format.date(event.occurredAt, 'dateTimeShort'), location].filter(Boolean).join(' · '),
        state: refused || event.type === 'inspectionFailed' || event.type === 'incidentReported' || event.type === 'delayReported' ? 'alert' : 'done',
        stateLabel: '',
      };
    }),
  );

  protected readonly tripExpenses = computed(() => {
    const trip = this.trip();
    return trip ? this.expenseService.forTrip(trip.id) : [];
  });
  protected readonly expenseTotals = computed(() => sumByCurrency(this.tripExpenses().map((e) => e.amount)));
  protected readonly documents = computed(() => {
    const trip = this.trip();
    return trip ? this.documentService.checkForTrip(trip) : [];
  });
  protected readonly tripDocuments = computed(() => {
    const trip = this.trip();
    return trip ? this.documentService.forTrip(trip) : [];
  });
  protected readonly pendingOps = computed(() => {
    const trip = this.trip();
    if (!trip) {
      return 0;
    }
    const eventIds = new Set(this.events().map((e) => e.id));
    return this.queue.openOperations().filter((op) => op.status !== 'conflict' && op.status !== 'rejected').filter((op) => op.entityId === trip.id || eventIds.has(op.entityId)).length;
  });

  constructor() {
    effect(() => {
      void this.load(this.tripId());
    });
    // Dispatch changed the trip, or it is no longer this driver's, while it is on the screen.
    effect(() => {
      const stored = this.store.byId(this.tripId());
      const shown = untracked(this.trip);
      if (!shown || shown.id !== untracked(this.tripId) || !untracked(this.store.loaded)) {
        return;
      }
      if (!stored || stored.version !== shown.version || stored.updatedAt !== shown.updatedAt || stored.status !== shown.status) {
        untracked(() => void this.load(shown.id, false));
      }
    });
  }

  protected problemKey(code: string): string {
    return syncProblemKey(this.i18n, code);
  }

  protected docTypeKey(type: string): TranslationKey {
    return `documents.types.${type}` as TranslationKey;
  }

  protected docStatusKey(status: string): TranslationKey {
    return `documents.status.${status}` as TranslationKey;
  }

  protected deliveryOutcomeKey(outcome: DeliveryConfirmation['outcome']): TranslationKey {
    return `delivery.outcomes.${outcome}`;
  }

  protected trailerTypeKey(type: Trailer['type']): TranslationKey {
    return `trips.trailerTypes.${type}`;
  }

  protected async refresh(): Promise<void> {
    await this.load(this.tripId(), false);
    await this.expenseService.load();
  }

  private async load(tripId: string, showSpinner = true): Promise<void> {
    if (showSpinner) {
      this.loading.set(true);
    }
    try {
      const trip = (await this.trips.getById(tripId)) ?? null;
      this.notFound.set(trip === null);
      this.trip.set(trip);
      if (!trip) {
        return;
      }
      this.store.upsert(trip);
      const [context, inspection, events, deliveries, vehicle, trailer] = await Promise.all([
        this.workflow.buildContext(trip),
        this.workflow.inspectionState(trip),
        this.trips.listEvents(trip.id),
        this.deliveries.listForTrip(trip.id),
        this.vehicles.getVehicle(trip.vehicleId),
        trip.trailerId ? this.vehicles.getTrailer(trip.trailerId) : Promise.resolve(null),
      ]);
      this.context.set(context);
      this.inspection.set(inspection);
      this.events.set(events);
      this.delivery.set(deliveries[0] ?? null);
      this.vehicle.set(vehicle);
      this.trailer.set(trailer);
      if (!this.documentService.loaded()) {
        await this.documentService.load();
      }
    } finally {
      this.loading.set(false);
    }
  }
}
