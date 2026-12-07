import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { OnboardingService } from '../../../core/services/onboarding.service';
import { Icon } from '../../../shared/components/icon/icon';
import { LanguageSwitch } from '../../../shared/components/language-switch/language-switch';
import { AppIconName } from '../../../shared/icons';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

interface Slide {
  icon: AppIconName;
  titleKey: TranslationKey;
  bodyKey: TranslationKey;
}

@Component({
  selector: 'app-welcome-page',
  imports: [Icon, TranslatePipe, LanguageSwitch],
  templateUrl: './welcome-page.html',
  styleUrl: './welcome-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WelcomePage {
  private readonly onboarding = inject(OnboardingService);
  private readonly router = inject(Router);

  protected readonly slides: readonly Slide[] = [
    { icon: 'truck', titleKey: 'onboarding.slides.work.title', bodyKey: 'onboarding.slides.work.body' },
    { icon: 'cloudOff', titleKey: 'onboarding.slides.offline.title', bodyKey: 'onboarding.slides.offline.body' },
    { icon: 'mapPin', titleKey: 'onboarding.slides.location.title', bodyKey: 'onboarding.slides.location.body' },
  ];
  protected readonly index = signal(0);
  protected readonly slide = computed(() => this.slides[this.index()]);
  protected readonly isLast = computed(() => this.index() === this.slides.length - 1);

  protected next(): void {
    if (this.isLast()) {
      void this.finish();
    } else {
      this.index.update((i) => i + 1);
    }
  }

  protected async finish(): Promise<void> {
    await this.onboarding.complete();
    await this.router.navigateByUrl('/login');
  }
}
