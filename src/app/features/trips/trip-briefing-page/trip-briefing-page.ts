import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AiAssistantService } from '../../../core/ai/ai-assistant.service';
import { TranslationService } from '../../../core/i18n/translation.service';
import { AiInsight } from '../../../core/models/ai-insight';
import { Trip } from '../../../core/models/trip';
import { TripRepository } from '../../../data-access/repositories/trip.repository';
import { AiInsightCard } from '../../../shared/components/ai-insight-card/ai-insight-card';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { ErrorState } from '../../../shared/components/error-state/error-state';
import { LoadingState } from '../../../shared/components/loading-state/loading-state';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

/** Optional, offline briefing built from the trip's own data (demo assistant). */
@Component({
  selector: 'app-trip-briefing-page',
  imports: [RouterLink, AiInsightCard, LoadingState, ErrorState, EmptyState, TranslatePipe],
  templateUrl: './trip-briefing-page.html',
  styleUrl: './trip-briefing-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TripBriefingPage {
  private readonly trips = inject(TripRepository);
  private readonly i18n = inject(TranslationService);
  protected readonly ai = inject(AiAssistantService);

  readonly tripId = input.required<string>();

  protected readonly trip = signal<Trip | null>(null);
  protected readonly insight = signal<AiInsight | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'error' | 'notFound'>('loading');

  constructor() {
    // Regenerate when the trip or the language changes, so formatted values follow the UI language.
    effect(() => {
      const tripId = this.tripId();
      this.i18n.language();
      if (this.ai.enabled()) {
        void this.generate(tripId);
      }
    });
  }

  protected retry(): void {
    void this.generate(this.tripId());
  }

  private async generate(tripId: string): Promise<void> {
    this.state.set('loading');
    try {
      const trip = await this.trips.getById(tripId);
      if (!trip) {
        this.state.set('notFound');
        return;
      }
      this.trip.set(trip);
      this.insight.set(await this.ai.tripBriefing(trip));
      this.state.set('ready');
    } catch {
      this.state.set('error');
    }
  }
}
