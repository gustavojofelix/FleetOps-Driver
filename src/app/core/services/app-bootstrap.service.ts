import { inject, Injectable, signal } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Keyboard, KeyboardResize } from '@capacitor/keyboard';
import { SplashScreen } from '@capacitor/splash-screen';
import { FixtureSeeder } from '../../data-access/mock/fixture-seeder';
import { AiAssistantService } from '../ai/ai-assistant.service';
import { APP_CONFIG } from '../config/app-config';
import { TranslationService } from '../i18n/translation.service';
import { SyncEngine } from '../sync/sync-engine.service';
import { AppSessionService } from './app-session.service';
import { ConnectivityService } from './connectivity.service';
import { DemoSettingsService } from './demo-settings.service';
import { OnboardingService } from './onboarding.service';
import { ReminderService } from './reminder.service';
import { ThemeService } from './theme.service';

/** Start-up sequence, run once by the app initializer before the first route renders. */
@Injectable({ providedIn: 'root' })
export class AppBootstrap {
  private readonly i18n = inject(TranslationService);
  private readonly theme = inject(ThemeService);
  private readonly demo = inject(DemoSettingsService);
  private readonly onboarding = inject(OnboardingService);
  private readonly reminders = inject(ReminderService);
  private readonly ai = inject(AiAssistantService);
  private readonly seeder = inject(FixtureSeeder);
  private readonly connectivity = inject(ConnectivityService);
  private readonly appSession = inject(AppSessionService);
  private readonly sync = inject(SyncEngine);
  private readonly config = inject(APP_CONFIG);

  /** Set when local storage could not be initialised (e.g. private browsing quota). */
  readonly storageError = signal(false);

  async init(): Promise<void> {
    await Promise.all([this.demo.init(), this.i18n.init(), this.theme.init(), this.onboarding.init(), this.reminders.init(), this.ai.init()]);
    try {
      if (this.config.demoMode) {
        await this.seeder.ensureSeeded();
      }
      await this.connectivity.init();
      await this.appSession.restore();
      await this.sync.start();
      if (!this.config.demoMode) {
        this.appSession.keepFresh();
      }
    } catch (error) {
      this.storageError.set(true);
      console.error('[bootstrap] Local storage initialisation failed', error instanceof Error ? error.name : 'unknown');
    } finally {
      await this.configureNativeShell();
    }
  }

  private async configureNativeShell(): Promise<void> {
    if (!Capacitor.isNativePlatform()) {
      return;
    }
    await Keyboard.setResizeMode({ mode: KeyboardResize.Native }).catch(() => undefined);
    // Hardware back navigates inside the app; it only leaves the app from the first screen.
    await App.addListener('backButton', ({ canGoBack }) => (canGoBack ? window.history.back() : void App.exitApp())).catch(() => undefined);
    await SplashScreen.hide().catch(() => undefined);
  }
}
