import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { DocumentService, DocumentView } from '../../../core/domain/document.service';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { DocumentStatus } from '../../../core/models/document-record';
import { DriverContextService } from '../../../core/services/driver-context.service';
import { ToastService } from '../../../core/services/toast.service';
import { AppIconName } from '../../icons';
import { AppDatePipe } from '../../pipes/format.pipes';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { Icon } from '../icon/icon';

const STATUS_VIEW: Record<DocumentStatus, { tone: string; icon: AppIconName }> = {
  expired: { tone: 'danger', icon: 'alert' },
  expiringSoon: { tone: 'warning', icon: 'clock' },
  valid: { tone: 'success', icon: 'check' },
  unknown: { tone: 'neutral', icon: 'info' },
};

@Component({
  selector: 'app-document-expiry-card',
  imports: [Icon, TranslatePipe, AppDatePipe],
  templateUrl: './document-expiry-card.html',
  styleUrl: './document-expiry-card.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DocumentExpiryCard {
  private readonly context = inject(DriverContextService);
  private readonly documents = inject(DocumentService);
  private readonly toast = inject(ToastService);

  readonly view = input.required<DocumentView>();
  readonly compact = input(false);
  protected readonly opening = signal(false);

  protected readonly typeKey = computed<TranslationKey>(() => `documents.types.${this.view().record.type}`);
  protected readonly statusKey = computed<TranslationKey>(() => `documents.status.${this.view().status}`);
  protected readonly ownerKey = computed<TranslationKey>(() => `documents.owner.${this.view().record.ownerType}`);
  protected readonly presentation = computed(() => STATUS_VIEW[this.view().status]);
  protected readonly ownerLabel = computed(() => {
    const record = this.view().record;
    if (record.ownerLabel) {
      return record.ownerLabel;
    }
    if (record.ownerType === 'vehicle') {
      return this.context.registrationOf(record.ownerId) ?? record.ownerId;
    }
    if (record.ownerType === 'driver') {
      return this.context.driver()?.fullName ?? '';
    }
    return record.ownerId;
  });

  protected async open(): Promise<void> {
    this.opening.set(true);
    try {
      const result = await this.documents.open(this.view().record);
      if (result !== 'opened') {
        this.toast.show(`documents.file.${result}`, 'warning');
      }
    } catch {
      this.toast.show('common.errors.actionFailed', 'danger');
    } finally {
      this.opening.set(false);
    }
  }
}
