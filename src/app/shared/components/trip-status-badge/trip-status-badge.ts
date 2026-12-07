import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { TripStatus } from '../../../core/models/trip-status';
import { AppIconName } from '../../icons';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { Icon } from '../icon/icon';

type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const PRESENTATION: Record<TripStatus, { tone: Tone; icon: AppIconName }> = {
  assigned: { tone: 'info', icon: 'bellRing' },
  accepted: { tone: 'info', icon: 'badgeCheck' },
  inspectionRequired: { tone: 'warning', icon: 'inspection' },
  readyToDepart: { tone: 'success', icon: 'check' },
  inTransit: { tone: 'success', icon: 'truck' },
  arrived: { tone: 'info', icon: 'mapPin' },
  delivered: { tone: 'success', icon: 'package' },
  completed: { tone: 'neutral', icon: 'checkCheck' },
  delayed: { tone: 'warning', icon: 'hourglass' },
  cancelled: { tone: 'neutral', icon: 'ban' },
  incidentReported: { tone: 'danger', icon: 'siren' },
};

/** Status shown with icon + text, never colour alone. */
@Component({
  selector: 'app-trip-status-badge',
  imports: [Icon, TranslatePipe],
  templateUrl: './trip-status-badge.html',
  styleUrl: './trip-status-badge.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TripStatusBadge {
  readonly status = input.required<TripStatus>();
  protected readonly presentation = computed(() => PRESENTATION[this.status()]);
  protected readonly labelKey = computed<TranslationKey>(() => `trips.status.${this.status()}`);
}
