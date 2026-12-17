import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Icon } from '../../../shared/components/icon/icon';
import { SyncStatusIndicator } from '../../../shared/components/sync-status-indicator/sync-status-indicator';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { APP_CONFIG } from '../../config/app-config';
import { TripLocationService } from '../../gps/trip-location.service';
import { TranslationKey } from '../../i18n/translation-key';

@Component({
  selector: 'app-header',
  imports: [RouterLink, Icon, SyncStatusIndicator, TranslatePipe],
  templateUrl: './app-header.html',
  styleUrl: './app-header.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppHeader {
  private readonly location = inject(Location);
  private readonly router = inject(Router);
  protected readonly tracking = inject(TripLocationService);
  protected readonly demoMode = inject(APP_CONFIG).demoMode;
  protected readonly readOnly = inject(APP_CONFIG).readOnly;

  readonly titleKey = input.required<TranslationKey>();
  readonly showBack = input(false);
  /** Where "back" goes when there is no in-app history (deep link, restored session). */
  readonly backFallback = input('/home');

  protected back(): void {
    const state = this.location.getState() as { navigationId?: number } | null;
    if (state?.navigationId && state.navigationId > 1) {
      this.location.back();
    } else {
      void this.router.navigateByUrl(this.backFallback());
    }
  }
}
