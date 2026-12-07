import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { AppIconName, AppIcons } from '../../icons';

/** Decorative Lucide icon. Meaning must always be conveyed by adjacent text or an aria-label on the control. */
@Component({
  selector: 'app-icon',
  imports: [LucideAngularModule],
  templateUrl: './icon.html',
  styleUrl: './icon.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Icon {
  readonly name = input.required<AppIconName>();
  readonly size = input(20);
  readonly strokeWidth = input(2);
  protected readonly data = computed(() => AppIcons[this.name()]);
}
