import type enDictionary from '../../../assets/i18n/en.json';

export const APP_LANGUAGES = ['pt-MZ', 'en'] as const;
export type AppLanguage = (typeof APP_LANGUAGES)[number];

/** Nested dictionary shape shared by every language file. */
export interface Dictionary {
  [key: string]: string | Dictionary;
}

type Leaves<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

/**
 * Every valid translation key, derived from the English dictionary.
 * Templates using the `translate` pipe are type-checked against this union.
 */
export type TranslationKey = Leaves<typeof enDictionary>;

export type TranslationParams = Record<string, string | number | null | undefined>;
