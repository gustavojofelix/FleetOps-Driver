import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '../../pipes/translate.pipe';

/** Skeleton placeholder for list/card content while local data loads. */
@Component({
  selector: 'app-loading-state',
  imports: [TranslatePipe],
  templateUrl: './loading-state.html',
  styleUrl: './loading-state.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoadingState {
  readonly rows = input(3);
  protected readonly placeholders = computed(() => Array.from({ length: this.rows() }, (_, index) => index));
}
