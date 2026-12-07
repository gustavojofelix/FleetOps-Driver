import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { DocumentService } from '../../../core/domain/document.service';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { DocumentOwnerType } from '../../../core/models/document-record';
import { DocumentExpiryCard } from '../../../shared/components/document-expiry-card/document-expiry-card';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { ErrorState } from '../../../shared/components/error-state/error-state';
import { Icon } from '../../../shared/components/icon/icon';
import { LoadingState } from '../../../shared/components/loading-state/loading-state';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

type OwnerFilter = 'all' | DocumentOwnerType;

const FILTERS: readonly { value: OwnerFilter; labelKey: TranslationKey }[] = [
  { value: 'all', labelKey: 'documents.filters.all' },
  { value: 'driver', labelKey: 'documents.filters.driver' },
  { value: 'vehicle', labelKey: 'documents.filters.vehicle' },
  { value: 'trip', labelKey: 'documents.filters.trip' },
];

@Component({
  selector: 'app-document-list-page',
  imports: [DocumentExpiryCard, EmptyState, ErrorState, LoadingState, Icon, TranslatePipe],
  templateUrl: './document-list-page.html',
  styleUrl: './document-list-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DocumentListPage implements OnInit {
  protected readonly documents = inject(DocumentService);
  protected readonly filters = FILTERS;
  protected readonly filter = signal<OwnerFilter>('all');
  protected readonly failed = signal(false);

  protected readonly visible = computed(() => {
    const filter = this.filter();
    return this.documents.views().filter((view) => filter === 'all' || view.record.ownerType === filter || (filter === 'vehicle' && view.record.ownerType === 'trailer'));
  });

  ngOnInit(): void {
    void this.reload();
  }

  protected async reload(): Promise<void> {
    try {
      this.failed.set(false);
      await this.documents.load();
    } catch {
      this.failed.set(true);
    }
  }
}
