import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TripLocationService } from '../../../core/gps/trip-location.service';
import { TripStore } from '../../../core/services/trip-store.service';
import { GpsStatusCard } from '../../../shared/components/gps-status-card/gps-status-card';
import { Icon } from '../../../shared/components/icon/icon';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

/** GPS diagnostics plus a plain-language explanation of what location data is collected and when. */
@Component({
  selector: 'app-location-page',
  imports: [GpsStatusCard, Icon, TranslatePipe],
  templateUrl: './location-page.html',
  styleUrl: './location-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LocationPage {
  protected readonly tracking = inject(TripLocationService);
  protected readonly activeTrip = inject(TripStore).activeTrip;

  protected stop(): void {
    void this.tracking.stopTracking();
  }
}
