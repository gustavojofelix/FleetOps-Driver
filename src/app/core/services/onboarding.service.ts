import { inject, Injectable, signal } from '@angular/core';
import { KeyValueStore } from '../storage/key-value-store';

const ONBOARDING_KEY = 'onboardingCompleted';

@Injectable({ providedIn: 'root' })
export class OnboardingService {
  private readonly store = inject(KeyValueStore);
  readonly completed = signal(false);

  async init(): Promise<void> {
    this.completed.set((await this.store.get<boolean>(ONBOARDING_KEY)) ?? false);
  }

  async complete(): Promise<void> {
    this.completed.set(true);
    await this.store.set(ONBOARDING_KEY, true);
  }
}
