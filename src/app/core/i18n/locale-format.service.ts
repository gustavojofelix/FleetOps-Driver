import { inject, Injectable } from '@angular/core';
import { APP_CONFIG } from '../config/app-config';
import { Money } from '../models/money';
import { TranslationService } from './translation.service';

export type DateStyle = 'date' | 'dateShort' | 'time' | 'dateTime' | 'dateTimeShort' | 'weekday' | 'longDate';

const DATE_OPTIONS: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  date: { day: '2-digit', month: 'short', year: 'numeric' },
  dateShort: { day: '2-digit', month: 'short' },
  time: { hour: '2-digit', minute: '2-digit' },
  dateTime: { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' },
  dateTimeShort: { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' },
  weekday: { weekday: 'long', day: 'numeric', month: 'long' },
  longDate: { day: 'numeric', month: 'long', year: 'numeric' },
};

/**
 * Locale-aware formatting. All times render in the configured operational time zone
 * (Africa/Maputo by default) regardless of the device setting.
 */
@Injectable({ providedIn: 'root' })
export class LocaleFormatService {
  private readonly i18n = inject(TranslationService);
  private readonly config = inject(APP_CONFIG);
  private readonly formatterCache = new Map<string, Intl.DateTimeFormat | Intl.NumberFormat>();

  get timeZone(): string {
    return this.config.timeZone;
  }

  date(value: string | Date | null | undefined, style: DateStyle = 'date'): string {
    if (value === null || value === undefined || value === '') {
      return '—';
    }
    const date = typeof value === 'string' ? new Date(value) : value;
    if (Number.isNaN(date.getTime())) {
      return '—';
    }
    const locale = this.i18n.intlLocale();
    const key = `d|${locale}|${style}`;
    let formatter = this.formatterCache.get(key) as Intl.DateTimeFormat | undefined;
    if (!formatter) {
      formatter = new Intl.DateTimeFormat(locale, { ...DATE_OPTIONS[style], timeZone: this.timeZone });
      this.formatterCache.set(key, formatter);
    }
    return formatter.format(date);
  }

  /** Formats in the original currency. Never converts between currencies. */
  money(value: Money | null | undefined): string {
    if (!value) {
      return '—';
    }
    const locale = this.i18n.intlLocale();
    const key = `m|${locale}|${value.currency}`;
    let formatter = this.formatterCache.get(key) as Intl.NumberFormat | undefined;
    if (!formatter) {
      formatter = new Intl.NumberFormat(locale, { style: 'currency', currency: value.currency, currencyDisplay: 'code' });
      this.formatterCache.set(key, formatter);
    }
    return formatter.format(value.amountMinor / 100);
  }

  number(value: number | null | undefined, maximumFractionDigits = 0): string {
    if (value === null || value === undefined || Number.isNaN(value)) {
      return '—';
    }
    const locale = this.i18n.intlLocale();
    const key = `n|${locale}|${maximumFractionDigits}`;
    let formatter = this.formatterCache.get(key) as Intl.NumberFormat | undefined;
    if (!formatter) {
      formatter = new Intl.NumberFormat(locale, { maximumFractionDigits });
      this.formatterCache.set(key, formatter);
    }
    return formatter.format(value);
  }

  /** Calendar day (YYYY-MM-DD) of an instant in the operational time zone. */
  dayKey(value: string | Date): string {
    const date = typeof value === 'string' ? new Date(value) : value;
    return new Intl.DateTimeFormat('en-CA', { timeZone: this.timeZone }).format(date);
  }
}
