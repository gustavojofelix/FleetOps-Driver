import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { TripFilter, TripStore, tripMatchesFilter, tripMatchesSearch } from '../../../core/services/trip-store.service';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { ErrorState } from '../../../shared/components/error-state/error-state';
import { Icon } from '../../../shared/components/icon/icon';
import { LoadingState } from '../../../shared/components/loading-state/loading-state';
import { TripCard } from '../../../shared/components/trip-card/trip-card';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

const FILTERS: readonly { value: TripFilter; labelKey: TranslationKey; emptyKey: TranslationKey }[] = [
  { value: 'active', labelKey: 'trips.filters.active', emptyKey: 'trips.empty.active' },
  { value: 'upcoming', labelKey: 'trips.filters.upcoming', emptyKey: 'trips.empty.upcoming' },
  { value: 'completed', labelKey: 'trips.filters.completed', emptyKey: 'trips.empty.completed' },
];

@Component({
  selector: 'app-trip-list-page',
  imports: [TripCard, Icon, EmptyState, ErrorState, LoadingState, TranslatePipe],
  templateUrl: './trip-list-page.html',
  styleUrl: './trip-list-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TripListPage {
  protected readonly store = inject(TripStore);
  protected readonly filters = FILTERS;

  /** Defaults to the active tab when there is an active trip, otherwise upcoming. */
  protected readonly selected = signal<TripFilter>(this.store.activeTrip() ? 'active' : 'upcoming');
  protected readonly query = signal('');

  protected readonly counts = computed(() => {
    const trips = this.store.trips();
    return Object.fromEntries(FILTERS.map((f) => [f.value, trips.filter((t) => tripMatchesFilter(t, f.value)).length])) as Record<TripFilter, number>;
  });

  protected readonly visible = computed(() => {
    const filter = this.selected();
    const query = this.query();
    const list = this.store.trips().filter((trip) => tripMatchesFilter(trip, filter) && tripMatchesSearch(trip, query));
    // Completed trips: most recent first. Others: soonest first.
    return filter === 'completed' ? [...list].sort((a, b) => b.plannedDeparture.localeCompare(a.plannedDeparture)) : list;
  });

  protected readonly emptyKey = computed(() => {
    if (this.query().trim()) {
      return 'trips.empty.search' as const;
    }
    return FILTERS.find((f) => f.value === this.selected())!.emptyKey;
  });

  protected onSearch(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
  }

  protected retry(): void {
    void this.store.load();
  }
}
