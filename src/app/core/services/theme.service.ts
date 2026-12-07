import { DOCUMENT } from '@angular/common';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { KeyValueStore } from '../storage/key-value-store';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

const THEME_PREFERENCE_KEY = 'theme';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly store = inject(KeyValueStore);
  private readonly document = inject(DOCUMENT);
  private readonly systemPrefersDark = signal(false);

  readonly preference = signal<ThemePreference>('system');
  readonly resolved = computed<ResolvedTheme>(() => {
    const preference = this.preference();
    if (preference === 'system') {
      return this.systemPrefersDark() ? 'dark' : 'light';
    }
    return preference;
  });

  constructor() {
    const media = this.document.defaultView?.matchMedia?.('(prefers-color-scheme: dark)');
    if (media) {
      this.systemPrefersDark.set(media.matches);
      const listener = (event: MediaQueryListEvent) => {
        this.systemPrefersDark.set(event.matches);
        this.apply();
      };
      media.addEventListener('change', listener);
      inject(DestroyRef).onDestroy(() => media.removeEventListener('change', listener));
    }
  }

  async init(): Promise<void> {
    const saved = await this.store.get<ThemePreference>(THEME_PREFERENCE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      this.preference.set(saved);
    }
    this.apply();
  }

  async setPreference(preference: ThemePreference): Promise<void> {
    this.preference.set(preference);
    this.apply();
    await this.store.set(THEME_PREFERENCE_KEY, preference);
  }

  private apply(): void {
    const theme = this.resolved();
    const root = this.document.documentElement;
    root.setAttribute('data-theme', theme);
    const meta = this.document.querySelector('meta[name="theme-color"]');
    meta?.setAttribute('content', theme === 'dark' ? '#0d1520' : '#13294b');
    if (Capacitor.isNativePlatform()) {
      // Header surfaces are dark in both themes, so the status bar uses light content.
      void StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);
    }
  }
}
