import { TranslationService } from '../../core/i18n/translation.service';

/** Why something was not accepted, in words for the driver; a general text for unknown codes. */
export function syncProblemKey(i18n: TranslationService, code: string): string {
  const key = `sync.problems.${code}`;
  return i18n.has(key) ? key : 'sync.problems.other';
}
