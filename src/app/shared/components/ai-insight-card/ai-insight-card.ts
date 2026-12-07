import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { AiInsight, InsightTone } from '../../../core/models/ai-insight';
import { AppIconName } from '../../icons';
import { AppDatePipe } from '../../pipes/format.pipes';
import { TranslateDynamicPipe, TranslatePipe } from '../../pipes/translate.pipe';
import { Icon } from '../icon/icon';

const TONE_ICONS: Record<InsightTone, AppIconName> = {
  neutral: 'dot',
  info: 'info',
  warning: 'warning',
  danger: 'alert',
  success: 'check',
};

/** Renders generated or rule-based insights with their provider label and limitations. */
@Component({
  selector: 'app-ai-insight-card',
  imports: [Icon, TranslatePipe, TranslateDynamicPipe, AppDatePipe],
  templateUrl: './ai-insight-card.html',
  styleUrl: './ai-insight-card.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AiInsightCard {
  readonly insight = input.required<AiInsight>();
  readonly titleKey = input.required<TranslationKey>();
  protected readonly toneIcons = TONE_ICONS;
}
