import { inject, Pipe, PipeTransform } from '@angular/core';
import { TranslationKey, TranslationParams } from '../../core/i18n/translation-key';
import { TranslationService } from '../../core/i18n/translation.service';

/**
 * Translates a typed key. Impure so the language signal is re-read on every
 * change-detection pass; lookups are O(1) map reads.
 */
@Pipe({ name: 'translate', pure: false })
export class TranslatePipe implements PipeTransform {
  private readonly i18n = inject(TranslationService);

  transform(key: TranslationKey, params?: TranslationParams): string {
    return this.i18n.t(key, params);
  }
}

/** Translates keys that originate from data (notifications, generated insights). */
@Pipe({ name: 'translateDynamic', pure: false })
export class TranslateDynamicPipe implements PipeTransform {
  private readonly i18n = inject(TranslationService);

  transform(key: string, params?: TranslationParams): string {
    return this.i18n.translate(key, params);
  }
}
