import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { APP_LANGUAGES, AppLanguage, TranslationKey } from '../../../core/i18n/translation-key';
import { TranslationService } from '../../../core/i18n/translation.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

/** Compact PT/EN toggle used before sign-in. Settings has the full preference. */
@Component({
  selector: 'app-language-switch',
  imports: [TranslatePipe],
  templateUrl: './language-switch.html',
  styleUrl: './language-switch.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LanguageSwitch {
  protected readonly i18n = inject(TranslationService);
  protected readonly languages = APP_LANGUAGES;
  /** ISO-style abbreviations, not prose; the accessible name comes from the translated label. */
  protected readonly short: Record<AppLanguage, string> = { 'pt-MZ': 'PT', en: 'EN' };
  protected readonly labels: Record<AppLanguage, TranslationKey> = {
    'pt-MZ': 'settings.language.options.pt-MZ',
    en: 'settings.language.options.en',
  };

  protected select(language: AppLanguage): void {
    void this.i18n.use(language);
  }
}
