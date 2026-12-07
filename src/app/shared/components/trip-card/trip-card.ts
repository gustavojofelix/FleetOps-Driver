import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Trip } from '../../../core/models/trip';
import { TripStop } from '../../../core/models/trip-stop';
import { DriverContextService } from '../../../core/services/driver-context.service';
import { AppDatePipe } from '../../pipes/format.pipes';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { Icon } from '../icon/icon';
import { TripStatusBadge } from '../trip-status-badge/trip-status-badge';

@Component({
  selector: 'app-trip-card',
  imports: [RouterLink, Icon, TripStatusBadge, TranslatePipe, AppDatePipe],
  templateUrl: './trip-card.html',
  styleUrl: './trip-card.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TripCard {
  private readonly context = inject(DriverContextService);

  readonly trip = input.required<Trip>();

  protected readonly origin = computed<TripStop | null>(() => this.trip().stops[0] ?? null);
  protected readonly destination = computed<TripStop | null>(() => this.trip().stops[this.trip().stops.length - 1] ?? null);
  protected readonly intermediateStops = computed(() => Math.max(0, this.trip().stops.length - 2));
  protected readonly registration = computed(() => this.context.registrationOf(this.trip().vehicleId));
  protected readonly needsAttention = computed(() => {
    const trip = this.trip();
    return trip.status === 'inspectionRequired' || trip.status === 'incidentReported' || trip.declineRequest !== null;
  });
}
