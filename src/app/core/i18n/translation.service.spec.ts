import { TestBed } from '@angular/core/testing';
import en from '../../../assets/i18n/en.json';
import ptMZ from '../../../assets/i18n/pt-MZ.json';
import { provideTestEnvironment } from '../../../testing/test-providers';
import { ThemeService } from '../services/theme.service';
import { KeyValueStore } from '../storage/key-value-store';
import { Dictionary } from './translation-key';
import { flatten, TranslationService } from './translation.service';

describe('translations', () => {
  it('has identical keys in Portuguese and English with no empty values', () => {
    const enKeys = flatten(en as Dictionary);
    const ptKeys = flatten(ptMZ as Dictionary);
    expect([...ptKeys.keys()].sort()).toEqual([...enKeys.keys()].sort());
    for (const [key, value] of [...enKeys, ...ptKeys]) {
      expect(value.trim(), key).not.toBe('');
    }
  });

  it('uses the same interpolation placeholders in both languages', () => {
    const placeholders = (value: string) => [...value.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort();
    const pt = flatten(ptMZ as Dictionary);
    for (const [key, value] of flatten(en as Dictionary)) {
      expect(placeholders(pt.get(key)!), key).toEqual(placeholders(value));
    }
  });
});

describe('TranslationService', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideTestEnvironment() });
  });

  it('defaults to Portuguese (Mozambique), switches without reload and persists the choice', async () => {
    const i18n = TestBed.inject(TranslationService);
    await i18n.init();
    expect(i18n.language()).toBe('pt-MZ');
    expect(i18n.t('nav.home')).toBe('Início');

    await i18n.use('en');
    expect(i18n.t('nav.home')).toBe('Home');
    expect(document.documentElement.lang).toBe('en');
    expect(await TestBed.inject(KeyValueStore).get('language')).toBe('en');
  });

  it('interpolates parameters and falls back to the key for unknown dynamic keys', async () => {
    const i18n = TestBed.inject(TranslationService);
    await i18n.use('en');
    expect(i18n.t('home.greeting.morning', { name: 'Armando' })).toBe('Good morning, Armando');
    expect(i18n.translate('does.not.exist')).toBe('does.not.exist');
  });

  it('restores the saved language on start-up', async () => {
    await TestBed.inject(KeyValueStore).set('language', 'en');
    const i18n = TestBed.inject(TranslationService);
    await i18n.init();
    expect(i18n.language()).toBe('en');
  });
});

describe('ThemeService', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideTestEnvironment() });
  });

  it('applies and persists light, dark and system preferences', async () => {
    const theme = TestBed.inject(ThemeService);
    await theme.init();
    expect(theme.preference()).toBe('system');

    await theme.setPreference('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(await TestBed.inject(KeyValueStore).get('theme')).toBe('dark');

    await theme.setPreference('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('restores the saved theme on start-up', async () => {
    await TestBed.inject(KeyValueStore).set('theme', 'dark');
    const theme = TestBed.inject(ThemeService);
    await theme.init();
    expect(theme.resolved()).toBe('dark');
  });
});
