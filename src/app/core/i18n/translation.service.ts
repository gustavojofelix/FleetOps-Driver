import { DOCUMENT } from '@angular/common';
import { computed, inject, Injectable, signal } from '@angular/core';
import { APP_CONFIG } from '../config/app-config';
import { KeyValueStore } from '../storage/key-value-store';
import { APP_LANGUAGES, AppLanguage, Dictionary, TranslationKey, TranslationParams } from './translation-key';

const LANGUAGE_PREFERENCE_KEY = 'language';

/** Dictionaries are bundled as lazy chunks so translations work fully offline. */
const DICTIONARY_LOADERS: Record<AppLanguage, () => Promise<Dictionary>> = {
  'pt-MZ': () => import('../../../assets/i18n/pt-MZ.json').then((m) => m.default as Dictionary),
  en: () => import('../../../assets/i18n/en.json').then((m) => m.default as Dictionary),
};

/** Intl locale used for dates, numbers and currency for each UI language. */
const INTL_LOCALES: Record<AppLanguage, string> = {
  'pt-MZ': 'pt-MZ',
  en: 'en-GB',
};

/**
 * Runtime translation with signals. Switching language re-renders bound templates
 * without reloading the application.
 */
@Injectable({ providedIn: 'root' })
export class TranslationService {
  private readonly store = inject(KeyValueStore);
  private readonly document = inject(DOCUMENT);
  private readonly config = inject(APP_CONFIG);

  private readonly dictionaries = signal<Partial<Record<AppLanguage, Dictionary>>>({});
  private readonly flatCache = new Map<AppLanguage, Map<string, string>>();

  readonly language = signal<AppLanguage>(this.config.defaultLanguage);
  readonly intlLocale = computed(() => INTL_LOCALES[this.language()]);
  readonly ready = computed(() => this.dictionaries()[this.language()] !== undefined);

  async init(): Promise<void> {
    const saved = await this.store.get<AppLanguage>(LANGUAGE_PREFERENCE_KEY);
    const language = saved && isAppLanguage(saved) ? saved : this.config.defaultLanguage;
    await this.use(language, false);
  }

  async use(language: AppLanguage, persist = true): Promise<void> {
    if (!this.dictionaries()[language]) {
      const dictionary = await DICTIONARY_LOADERS[language]();
      this.flatCache.set(language, flatten(dictionary));
      this.dictionaries.update((current) => ({ ...current, [language]: dictionary }));
    }
    this.language.set(language);
    this.document.documentElement.lang = language;
    if (persist) {
      await this.store.set(LANGUAGE_PREFERENCE_KEY, language);
    }
  }

  /** Registers an already-loaded dictionary (used by tests). */
  register(language: AppLanguage, dictionary: Dictionary): void {
    this.flatCache.set(language, flatten(dictionary));
    this.dictionaries.update((current) => ({ ...current, [language]: dictionary }));
  }

  t(key: TranslationKey, params?: TranslationParams): string {
    return this.translate(key, params);
  }

  /** For keys that come from data (notifications, insights). Falls back to the key itself. */
  translate(key: string, params?: TranslationParams): string {
    const language = this.language();
    // Reading the signal registers a dependency so callers re-render after a language load.
    this.dictionaries();
    const value = this.flatCache.get(language)?.get(key) ?? this.flatCache.get('en')?.get(key) ?? key;
    return params ? interpolate(value, params) : value;
  }

  has(key: string): boolean {
    return this.flatCache.get(this.language())?.has(key) ?? false;
  }
}

export function isAppLanguage(value: string): value is AppLanguage {
  return (APP_LANGUAGES as readonly string[]).includes(value);
}

export function flatten(dictionary: Dictionary, prefix = '', target = new Map<string, string>()): Map<string, string> {
  for (const [key, value] of Object.entries(dictionary)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') {
      target.set(path, value);
    } else {
      flatten(value, path, target);
    }
  }
  return target;
}

function interpolate(template: string, params: TranslationParams): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined || value === null ? '' : String(value);
  });
}
