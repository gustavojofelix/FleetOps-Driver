import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DriverContextService } from '../../../core/services/driver-context.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { Icon } from '../icon/icon';

/**
 * How to reach the organisation's configured dispatch team. Never shows an invented number,
 * and states clearly that the app is not a substitute for emergency services.
 */
@Component({
  selector: 'app-emergency-contact-card',
  imports: [Icon, TranslatePipe],
  templateUrl: './emergency-contact-card.html',
  styleUrl: './emergency-contact-card.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EmergencyContactCard {
  private readonly context = inject(DriverContextService);
  readonly compact = input(false);

  protected readonly dispatch = computed(() => this.context.organization()?.dispatch ?? null);
  protected readonly telHref = computed(() => {
    const phone = this.dispatch()?.phone;
    return phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : null;
  });
}
