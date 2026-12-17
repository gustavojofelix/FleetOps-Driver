import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { DocumentService } from '../../../core/domain/document.service';
import { APP_CONFIG, Feature } from '../../../core/config/app-config';
import { ExpenseService } from '../../../core/domain/expense.service';
import { IncidentService } from '../../../core/domain/incident.service';
import { TransitionContext } from '../../../core/domain/trip-state-machine';
import { TripWorkflowService } from '../../../core/domain/trip-workflow.service';
import { LocaleFormatService } from '../../../core/i18n/locale-format.service';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { Trip } from '../../../core/models/trip';
import { Clock } from '../../../core/services/clock';
import { ConnectivityService } from '../../../core/services/connectivity.service';
import { DriverContextService } from '../../../core/services/driver-context.service';
import { TripStore } from '../../../core/services/trip-store.service';
import { SyncQueueService } from '../../../core/sync/sync-queue.service';
import { DocumentExpiryCard } from '../../../shared/components/document-expiry-card/document-expiry-card';
import { EmergencyContactCard } from '../../../shared/components/emergency-contact-card/emergency-contact-card';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { ErrorState } from '../../../shared/components/error-state/error-state';
import { Icon } from '../../../shared/components/icon/icon';
import { LoadingState } from '../../../shared/components/loading-state/loading-state';
import { PrimaryActionButton } from '../../../shared/components/primary-action-button/primary-action-button';
import { TripStatusBadge } from '../../../shared/components/trip-status-badge/trip-status-badge';
import { AppIconName } from '../../../shared/icons';
import { AppDatePipe } from '../../../shared/pipes/format.pipes';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

interface QuickAction {
  feature?: Feature;
  icon: AppIconName;
  labelKey: TranslationKey;
  link: string;
  query?: Record<string, string>;
}

@Component({
  selector: 'app-home-page',
  imports: [
    RouterLink,
    Icon,
    TripStatusBadge,
    PrimaryActionButton,
    EmptyState,
    ErrorState,
    LoadingState,
    DocumentExpiryCard,
    EmergencyContactCard,
    TranslatePipe,
    AppDatePipe,
  ],
  templateUrl: './home-page.html',
  styleUrl: './home-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomePage {
  protected readonly router = inject(Router);
  private readonly workflow = inject(TripWorkflowService);
  private readonly format = inject(LocaleFormatService);
  private readonly clock = inject(Clock);
  protected readonly context = inject(DriverContextService);
  protected readonly trips = inject(TripStore);
  protected readonly connectivity = inject(ConnectivityService);
  protected readonly queue = inject(SyncQueueService);
  protected readonly expenses = inject(ExpenseService);
  protected readonly documents = inject(DocumentService);
  private readonly incidents = inject(IncidentService);
  private readonly features = inject(APP_CONFIG).features;

  protected readonly now = signal(this.clock.now());
  protected readonly activeTrip = this.trips.activeTrip;
  protected readonly nextTrip = this.trips.nextTrip;
  /** The trip the home screen focuses on: what the driver is doing now, else what comes next. */
  protected readonly focusTrip = computed(() => this.activeTrip() ?? this.nextTrip());
  protected readonly focusContext = signal<TransitionContext | null>(null);

  protected readonly greetingKey = computed<TranslationKey>(() => {
    const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: this.format.timeZone }).format(this.now()));
    if (hour < 12) {
      return 'home.greeting.morning';
    }
    return hour < 18 ? 'home.greeting.afternoon' : 'home.greeting.evening';
  });

  protected readonly progress = computed(() => {
    const trip = this.focusTrip();
    // The backend knows when a trip left and arrived, not which stop it has reached.
    if (!trip || !this.features.stopProgress) {
      return null;
    }
    const done = trip.stops.filter((stop) => stop.status === 'departed' || stop.status === 'skipped').length;
    const nextStop = trip.stops.find((stop) => stop.status === 'pending' || stop.status === 'arrived') ?? null;
    return { done, total: trip.stops.length, percent: Math.round((done / Math.max(1, trip.stops.length)) * 100), nextStop };
  });

  protected readonly needsInspection = computed(() => {
    const trip = this.focusTrip();
    const ctx = this.focusContext();
    if (!trip || !ctx || !trip.requiresPreTripInspection) {
      return false;
    }
    return ['assigned', 'accepted', 'inspectionRequired'].includes(trip.status) && !ctx.passedInspection;
  });
  protected readonly safetyBlocked = computed(() => this.focusContext()?.unresolvedSafetyFailure === true && !this.focusTrip()?.inspectionOverride);
  protected readonly openSafetyIncidents = computed(() =>
    this.incidents.incidents().filter((incident) => incident.status === 'open' && (incident.severity === 'high' || incident.severity === 'critical')),
  );
  protected readonly topDocumentAlerts = computed(() => this.documents.alerts().slice(0, 2));

  protected readonly quickActions = computed<QuickAction[]>(() => {
    const trip = this.focusTrip();
    const tripQuery: Record<string, string> = trip ? { tripId: trip.id } : {};
    const actions: QuickAction[] = [
      { feature: 'expenses', icon: 'receipt', labelKey: 'home.quick.addExpense', link: '/expenses/new', query: tripQuery },
      { feature: 'expenses', icon: 'fuel', labelKey: 'home.quick.addFuel', link: '/expenses/new', query: { ...tripQuery, category: 'fuel' } },
      { feature: 'incidents', icon: 'siren', labelKey: 'home.quick.reportIncident', link: '/incidents/new', query: tripQuery },
      { feature: 'documents', icon: 'document', labelKey: 'home.quick.documents', link: '/documents' },
    ];
    if (trip && (trip.status === 'inTransit')) {
      actions.splice(2, 0, { icon: 'hourglass', labelKey: 'home.quick.reportDelay', link: `/trips/${trip.id}/delay` });
    }
    return actions.filter((action) => !action.feature || this.features[action.feature]);
  });

  constructor() {
    effect(() => {
      const trip = this.focusTrip();
      if (trip) {
        void this.loadContext(trip);
      } else {
        this.focusContext.set(null);
      }
    });
  }

  protected openTrip(trip: Trip): void {
    void this.router.navigate(['/trips', trip.id]);
  }

  protected retry(): void {
    void this.trips.load();
  }

  private async loadContext(trip: Trip): Promise<void> {
    try {
      this.focusContext.set(await this.workflow.buildContext(trip));
    } catch {
      this.focusContext.set(null);
    }
  }
}
