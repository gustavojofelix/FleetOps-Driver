import { IsoDateTime } from './common';
import { EntityRef } from './entity-ref';

export type AiInsightKind = 'tripBriefing' | 'expenseAnomaly' | 'incidentDraft';

/** `mock-local` = deterministic local generator; `rules` = fixed threshold rules. Neither is a language model. */
export type AiProviderKind = 'mock-local' | 'rules' | 'remote';

export type InsightTone = 'neutral' | 'info' | 'warning' | 'danger' | 'success';

/** A localisable line of generated content: a translation key plus data-derived parameters. */
export interface InsightItem {
  key: string;
  params: Record<string, string | number>;
  tone: InsightTone;
}

export interface InsightSection {
  titleKey: string;
  items: InsightItem[];
}

export interface AiInsight {
  id: string;
  kind: AiInsightKind;
  provider: AiProviderKind;
  generatedAt: IsoDateTime;
  entity: EntityRef | null;
  sections: InsightSection[];
  /** Always shown with the insight so its limitations are visible. */
  disclaimerKey: string;
}
