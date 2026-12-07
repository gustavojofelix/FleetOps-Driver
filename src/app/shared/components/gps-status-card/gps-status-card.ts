import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { TripLocationService } from '../../../core/gps/trip-location.service';
import { LocationService } from '../../../core/gps/location-service';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { ToastService } from '../../../core/services/toast.service';
import { AppDatePipe, AppNumberPipe } from '../../pipes/format.pipes';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { Icon } from '../icon/icon';

/**
 * Shows the real location provider state. Displays coordinates only from an actual fix;
 * when there is none it says so instead of showing placeholder data.
 */
@Component({
  selector: 'app-gps-status-card',
  imports: [Icon, TranslatePipe, AppDatePipe, AppNumberPipe],
  templateUrl: './gps-status-card.html',
  styleUrl: './gps-status-card.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GpsStatusCard implements OnInit {
  protected readonly location = inject(LocationService);
  protected readonly tracking = inject(TripLocationService);
  private readonly toast = inject(ToastService);

  /** When set, offers foreground sharing for this trip. */
  readonly tripId = input<string | null>(null);
  /** Trip is on the road, so sharing may be started. */
  readonly trackingAllowed = input(false);
  readonly showDiagnostics = input(false);

  protected readonly checking = signal(false);
  protected readonly sourceKey: TranslationKey = Capacitor.isNativePlatform() ? 'gps.source.device' : 'gps.source.browser';

  protected readonly status = this.location.status;
  protected readonly latest = this.location.latest;
  protected readonly errorKey = computed<TranslationKey | null>(() => {
    const status = this.status();
    if (status.state === 'error') {
      return `gps.errors.${status.error}`;
    }
    const permission = this.location.permission();
    if (permission === 'denied') {
      return 'gps.errors.permissionDenied';
    }
    if (permission === 'unsupported') {
      return 'gps.errors.unsupported';
    }
    return null;
  });
  protected readonly isTrackingThisTrip = computed(() => this.tripId() !== null && this.tracking.trackedTripId() === this.tripId());

  ngOnInit(): void {
    void this.location.checkPermission();
  }

  protected async checkNow(): Promise<void> {
    this.checking.set(true);
    try {
      const permission = await this.location.checkPermission();
      if (permission !== 'granted') {
        const requested = await this.location.requestPermission();
        if (requested !== 'granted') {
          return;
        }
      }
      await this.location.getCurrentPosition();
    } finally {
      this.checking.set(false);
    }
  }

  protected async toggleTracking(): Promise<void> {
    const tripId = this.tripId();
    if (!tripId) {
      return;
    }
    if (this.isTrackingThisTrip()) {
      await this.tracking.stopTracking();
      this.toast.show('gps.tracking.stopped', 'info');
      return;
    }
    const started = await this.tracking.startTracking(tripId);
    this.toast.show(started ? 'gps.tracking.started' : 'gps.tracking.couldNotStart', started ? 'success' : 'warning');
  }
}
