import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { AppIconName } from '../../icons';
import { Icon } from '../icon/icon';

export type TimelineState = 'done' | 'current' | 'pending' | 'skipped' | 'alert';

/** Display-ready timeline entry; the parent translates text so the timeline stays generic. */
export interface TimelineItem {
  id: string;
  icon: AppIconName;
  title: string;
  subtitle?: string | null;
  meta?: string | null;
  state: TimelineState;
  /** Accessible state label (e.g. "completed"), since state is also shown by colour. */
  stateLabel: string;
}

@Component({
  selector: 'app-status-timeline',
  imports: [Icon],
  templateUrl: './status-timeline.html',
  styleUrl: './status-timeline.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatusTimeline {
  readonly items = input.required<readonly TimelineItem[]>();
  readonly ariaLabel = input<string>('');
}
