import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, ActivatedRouteSnapshot, NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, map, startWith } from 'rxjs';
import { OfflineIndicator } from '../../../shared/components/offline-indicator/offline-indicator';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { TranslationKey } from '../../i18n/translation-key';
import { AppHeader } from '../app-header/app-header';
import { BottomNavigation } from '../bottom-navigation/bottom-navigation';

export interface ShellRouteData {
  titleKey: TranslationKey;
  /** Sub-pages show a back button; tab roots do not. */
  back?: boolean;
  backFallback?: string;
}

/** Signed-in frame: header, offline banner, page outlet and bottom navigation. */
@Component({
  selector: 'app-shell-layout',
  imports: [RouterOutlet, AppHeader, BottomNavigation, OfflineIndicator, TranslatePipe],
  templateUrl: './shell-layout.html',
  styleUrl: './shell-layout.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShellLayout {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly page = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      startWith(null),
      map(() => deepestData(this.route.snapshot)),
    ),
    { initialValue: deepestData(this.route.snapshot) },
  );
}

function deepestData(snapshot: ActivatedRouteSnapshot): ShellRouteData {
  let current = snapshot;
  let data = current.data as Partial<ShellRouteData>;
  while (current.firstChild) {
    current = current.firstChild;
    if ((current.data as Partial<ShellRouteData>).titleKey) {
      data = current.data as Partial<ShellRouteData>;
    }
  }
  return { titleKey: data.titleKey ?? 'app.name', back: data.back ?? false, backFallback: data.backFallback ?? '/home' };
}
