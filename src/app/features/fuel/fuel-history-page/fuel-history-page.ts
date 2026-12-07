import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ExpenseService } from '../../../core/domain/expense.service';
import { DriverContextService } from '../../../core/services/driver-context.service';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { Icon } from '../../../shared/components/icon/icon';
import { SyncStateBadge } from '../../../shared/components/sync-state-badge/sync-state-badge';
import { AppDatePipe, AppNumberPipe, MoneyPipe } from '../../../shared/pipes/format.pipes';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { estimateConsumption } from '../fuel-consumption';

@Component({
  selector: 'app-fuel-history-page',
  imports: [RouterLink, Icon, EmptyState, SyncStateBadge, TranslatePipe, AppDatePipe, AppNumberPipe, MoneyPipe],
  templateUrl: './fuel-history-page.html',
  styleUrl: './fuel-history-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FuelHistoryPage {
  private readonly expenses = inject(ExpenseService);
  protected readonly context = inject(DriverContextService);

  protected readonly fills = computed(() => this.expenses.expenses().filter((expense) => expense.fuel !== null));

  protected readonly estimates = computed(() => {
    const vehicleIds = [...new Set(this.fills().map((fill) => fill.vehicleId))];
    return vehicleIds.map((vehicleId) => ({ vehicleId, estimate: estimateConsumption(this.expenses.expenses(), vehicleId) }));
  });
}
