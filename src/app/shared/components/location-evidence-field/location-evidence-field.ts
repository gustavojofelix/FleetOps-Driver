import { ChangeDetectionStrategy, Component, inject, input, model, OnInit, signal } from '@angular/core';
import { LocationService } from '../../../core/gps/location-service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { Icon } from '../icon/icon';

/**
 * Explains how location evidence will be attached to an event. GPS is used only when
 * already permitted; otherwise the driver can describe the place in words.
 */
@Component({
  selector: 'app-location-evidence-field',
  imports: [Icon, TranslatePipe],
  templateUrl: './location-evidence-field.html',
  styleUrl: './location-evidence-field.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LocationEvidenceField implements OnInit {
  protected readonly location = inject(LocationService);

  readonly description = model('');
  readonly fieldId = input('location-note');
  protected readonly requesting = signal(false);

  ngOnInit(): void {
    void this.location.checkPermission();
  }

  protected async allow(): Promise<void> {
    this.requesting.set(true);
    try {
      await this.location.requestPermission();
    } finally {
      this.requesting.set(false);
    }
  }

  protected onInput(event: Event): void {
    this.description.set((event.target as HTMLInputElement).value);
  }
}
