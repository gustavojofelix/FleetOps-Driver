import { inject, Injectable } from '@angular/core';
import { newId } from '../../shared/utils/id';
import { LocaleFormatService } from '../i18n/locale-format.service';
import { TranslationService } from '../i18n/translation.service';
import { AiInsight, InsightItem, InsightSection } from '../models/ai-insight';
import { IncidentSeverity, IncidentType } from '../models/incident';
import { Clock } from '../services/clock';
import { AiProvider, IncidentDraft, IncidentDraftInput, TripBriefingContext } from './ai-provider';

/** Keyword lists (Portuguese and English). Order defines tie-break priority. */
const TYPE_KEYWORDS: readonly [IncidentType, readonly string[]][] = [
  ['accident', ['acidente', 'colis', 'bateu', 'embat', 'capot', 'despist', 'atropel', 'accident', 'crash', 'collision', 'hit ']],
  ['theft', ['roubo', 'roubad', 'furto', 'assalt', 'theft', 'stolen', 'robbery', 'siphon']],
  ['safetyIssue', ['fumo', 'fogo', 'incêndio', 'incendio', 'fuga de', 'perigo', 'smoke', 'fire', 'leak', 'unsafe', 'danger']],
  ['breakdown', ['avaria', 'avariad', 'pneu', 'furo', 'motor', 'embraiagem', 'sobreaquec', 'bateria', 'breakdown', 'puncture', 'flat tyre', 'tyre', 'engine', 'overheat', 'battery']],
  ['cargoDamage', ['danific', 'partid', 'esmagad', 'molhad', 'rasgad', 'damage', 'broken', 'crushed', 'wet ', 'torn']],
  ['roadObstruction', ['bloquead', 'obstru', 'inunda', 'árvore', 'estrada cortada', 'ponte', 'blocked', 'flood', 'fallen tree', 'road closed', 'bridge']],
  ['delay', ['atraso', 'fila', 'espera', 'demora', 'congest', 'delay', 'queue', 'waiting', 'traffic']],
];

const CRITICAL_TERMS = ['ferid', 'vítima', 'vitima', 'morte', 'morto', 'fogo', 'incêndio', 'incendio', 'injur', 'dead', 'fatal', 'fire'];

const DEFAULT_SEVERITY: Record<IncidentType, IncidentSeverity> = {
  accident: 'high',
  theft: 'high',
  safetyIssue: 'high',
  breakdown: 'medium',
  cargoDamage: 'medium',
  roadObstruction: 'medium',
  delay: 'low',
  other: 'low',
};

/**
 * Deterministic, offline "assistant". It only re-arranges facts already present in the app
 * (trip data, documents, inspection results, the driver's own words). It is not a language
 * model and never invents traffic, weather, closures, legal requirements or vehicle conditions.
 */
@Injectable()
export class MockAiProvider extends AiProvider {
  readonly kind = 'mock-local' as const;
  private readonly format = inject(LocaleFormatService);
  private readonly i18n = inject(TranslationService);
  private readonly clock = inject(Clock);

  async generateTripBriefing(context: TripBriefingContext): Promise<AiInsight> {
    const sections: InsightSection[] = [
      this.routeSection(context),
      this.documentSection(context),
      this.inspectionSection(context),
      this.instructionSection(context),
      this.warningSection(context),
      this.missingSection(context),
    ].filter((section) => section.items.length > 0);

    return {
      id: newId('ins'),
      kind: 'tripBriefing',
      provider: this.kind,
      generatedAt: this.clock.nowIso(),
      entity: { type: 'trip', id: context.trip.id },
      sections,
      disclaimerKey: 'ai.disclaimer.briefing',
    };
  }

  async draftIncidentReport(input: IncidentDraftInput): Promise<IncidentDraft> {
    const text = tidy(input.text);
    const haystack = ` ${text.toLocaleLowerCase()} `;
    const matchedTerms: string[] = [];

    let suggestedType: IncidentType | null = null;
    let bestScore = 0;
    for (const [type, keywords] of TYPE_KEYWORDS) {
      const hits = keywords.filter((keyword) => haystack.includes(keyword));
      if (hits.length > bestScore) {
        bestScore = hits.length;
        suggestedType = type;
      }
      matchedTerms.push(...hits.map((hit) => hit.trim()));
    }
    const critical = CRITICAL_TERMS.filter((term) => haystack.includes(term));
    matchedTerms.push(...critical);
    const suggestedSeverity: IncidentSeverity | null = critical.length ? 'critical' : suggestedType ? DEFAULT_SEVERITY[suggestedType] : null;

    const missing: InsightItem[] = [];
    const ask = (key: string) => missing.push({ key, params: {}, tone: 'info' });
    if (text.length < 40) {
      ask('ai.incident.missing.moreDetail');
    }
    if (suggestedType === 'accident' && !/(ferid|injur|vítima|vitima|ningu[eé]m|no one|nobody)/i.test(text)) {
      ask('ai.incident.missing.injuries');
    }
    if (suggestedType === 'accident' && !/(outro|terceir|other vehicle|third)/i.test(text)) {
      ask('ai.incident.missing.otherParties');
    }
    if (suggestedType === 'cargoDamage' && !/\d/.test(text)) {
      ask('ai.incident.missing.quantity');
    }
    if (suggestedType === 'breakdown' && !/(continu|seguir|parado|immobil|imobiliz|cannot|can't|stopped)/i.test(text)) {
      ask('ai.incident.missing.canContinue');
    }
    if (!input.hasLocation) {
      ask('ai.incident.missing.location');
    }
    if (!input.immediateAction.trim()) {
      ask('ai.incident.missing.immediateAction');
    }
    if (input.photoCount === 0 && (suggestedType === 'accident' || suggestedType === 'cargoDamage' || suggestedType === 'breakdown')) {
      ask('ai.incident.missing.photos');
    }

    return {
      description: text,
      suggestedType,
      suggestedSeverity,
      matchedTerms: [...new Set(matchedTerms)].slice(0, 8),
      missingInformation: missing,
      provider: this.kind,
      disclaimerKey: 'ai.disclaimer.incident',
    };
  }

  private routeSection({ trip }: TripBriefingContext): InsightSection {
    const origin = trip.stops[0];
    const destination = trip.stops[trip.stops.length - 1];
    const items: InsightItem[] = [
      item('ai.briefing.route', { origin: origin?.city ?? '—', destination: destination?.city ?? '—', stops: Math.max(0, trip.stops.length - 2) }),
      item('ai.briefing.window', { departure: this.format.date(trip.plannedDeparture, 'dateTimeShort'), arrival: this.format.date(trip.plannedArrival, 'dateTimeShort') }),
    ];
    if (trip.plannedDistanceKm) {
      items.push(item('ai.briefing.distance', { km: this.format.number(trip.plannedDistanceKm) }));
    }
    for (const stop of trip.stops.filter((s) => s.type === 'border')) {
      items.push(item('ai.briefing.border', { name: stop.name }, 'info'));
    }
    return { titleKey: 'ai.briefing.sections.route', items };
  }

  private documentSection({ documents }: TripBriefingContext): InsightSection {
    const items: InsightItem[] = [];
    let valid = 0;
    for (const check of documents) {
      const name = this.i18n.translate(`documents.types.${check.type}`);
      if (!check.document) {
        items.push(item('ai.briefing.docMissing', { document: name }, 'warning'));
      } else if (check.document.status === 'expired') {
        items.push(item('ai.briefing.docExpired', { document: name }, 'danger'));
      } else if (check.document.status === 'expiringSoon') {
        items.push(item('ai.briefing.docExpiring', { document: name, days: check.document.daysToExpiry ?? 0 }, 'warning'));
      } else if (check.document.status === 'unknown') {
        items.push(item('ai.briefing.docUnknown', { document: name }, 'info'));
      } else {
        valid++;
      }
    }
    if (valid > 0) {
      items.push(item('ai.briefing.docsValid', { count: valid }, 'success'));
    }
    return { titleKey: 'ai.briefing.sections.documents', items };
  }

  private inspectionSection({ trip, inspection }: TripBriefingContext): InsightSection {
    const items: InsightItem[] = [];
    if (inspection.unresolvedSafetyFailure) {
      items.push(item('ai.briefing.inspectionSafetyFailure', {}, 'danger'));
    } else if (inspection.passed && inspection.latest?.submittedAt) {
      items.push(item('ai.briefing.inspectionPassed', { time: this.format.date(inspection.latest.submittedAt, 'dateTimeShort') }, 'success'));
    } else if (trip.requiresPreTripInspection) {
      items.push(item('ai.briefing.inspectionOutstanding', {}, 'warning'));
    }
    return { titleKey: 'ai.briefing.sections.inspection', items };
  }

  private instructionSection({ trip }: TripBriefingContext): InsightSection {
    const items = trip.instructions.length
      ? trip.instructions.map((text) => item('ai.briefing.instruction', { text }))
      : [item('ai.briefing.noInstructions', {}, 'info')];
    return { titleKey: 'ai.briefing.sections.instructions', items };
  }

  private warningSection({ trip, events, incidents }: TripBriefingContext): InsightSection {
    const items: InsightItem[] = [];
    const delays = events.filter((event) => event.type === 'delayReported');
    if (delays.length) {
      const last = delays[delays.length - 1];
      items.push(
        item('ai.briefing.delaysRecorded', { count: delays.length, reason: last.reasonCode ? this.i18n.translate(`trips.delayReasons.${last.reasonCode}`) : '—' }, 'warning'),
      );
    }
    const open = incidents.filter((incident) => incident.status !== 'resolved');
    if (open.length) {
      items.push(item('ai.briefing.openIncidents', { count: open.length }, 'warning'));
    }
    if (trip.cargo.hazardous) {
      items.push(item('ai.briefing.hazardous', {}, 'danger'));
    }
    const budgetCurrencies = [trip.budget.fuel, trip.budget.tolls, trip.budget.allowances]
      .filter((money): money is NonNullable<typeof money> => money !== null)
      .map((money) => money.currency);
    const foreign = [...new Set(budgetCurrencies.filter((currency) => currency !== 'MZN'))];
    if (foreign.length) {
      items.push(item('ai.briefing.foreignCurrency', { currencies: foreign.join(', ') }, 'info'));
    }
    if (trip.declineRequest) {
      items.push(item('ai.briefing.declinePending', {}, 'warning'));
    }
    return { titleKey: 'ai.briefing.sections.warnings', items };
  }

  private missingSection({ trip }: TripBriefingContext): InsightSection {
    const items: InsightItem[] = [];
    const untimed = trip.stops.filter((stop) => !stop.plannedArrival).length;
    if (untimed) {
      items.push(item('ai.briefing.missingStopTimes', { count: untimed }, 'info'));
    }
    if (trip.cargo.lines.length === 0) {
      items.push(item('ai.briefing.missingCargoLines', {}, 'info'));
    }
    if (trip.cargo.containerNumbers.length > 0 && trip.cargo.sealNumbers.length === 0) {
      items.push(item('ai.briefing.missingSeals', {}, 'info'));
    }
    if (!trip.trailerId && trip.cargo.containerNumbers.length > 0) {
      items.push(item('ai.briefing.missingTrailer', {}, 'warning'));
    }
    if (trip.plannedDistanceKm === null) {
      items.push(item('ai.briefing.missingDistance', {}, 'info'));
    }
    if (items.length === 0) {
      items.push(item('ai.briefing.nothingMissing', {}, 'success'));
    }
    return { titleKey: 'ai.briefing.sections.missing', items };
  }
}

function item(key: string, params: InsightItem['params'], tone: InsightItem['tone'] = 'neutral'): InsightItem {
  return { key, params, tone };
}

/** Whitespace, capitalisation and final punctuation only — wording and facts are untouched. */
export function tidy(text: string): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  if (!collapsed) {
    return '';
  }
  const capitalised = collapsed.replace(/(^|[.!?]\s+)(\p{Ll})/gu, (_match, prefix: string, letter: string) => prefix + letter.toLocaleUpperCase());
  return /[.!?]$/.test(capitalised) ? capitalised : `${capitalised}.`;
}
