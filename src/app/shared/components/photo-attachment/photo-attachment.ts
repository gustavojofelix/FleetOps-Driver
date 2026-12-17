import { ChangeDetectionStrategy, Component, computed, effect, inject, input, model, signal } from '@angular/core';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { AttachmentKind, AttachmentRef } from '../../../core/models/attachment-ref';
import { PhotoCaptureService } from '../../../core/services/photo-capture.service';
import { ToastService } from '../../../core/services/toast.service';
import { AttachmentStore } from '../../../core/storage/attachment-store';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { Icon } from '../icon/icon';

/** Captures photos/receipts with the camera and shows thumbnails, also of files already sent. */
@Component({
  selector: 'app-photo-attachment',
  imports: [Icon, TranslatePipe],
  templateUrl: './photo-attachment.html',
  styleUrl: './photo-attachment.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PhotoAttachment {
  private readonly camera = inject(PhotoCaptureService);
  private readonly store = inject(AttachmentStore);
  private readonly toast = inject(ToastService);

  readonly photos = model<AttachmentRef[]>([]);
  readonly kind = input<AttachmentKind>('photo');
  readonly max = input(4);
  readonly disabled = input(false);
  readonly labelKey = input<TranslationKey>('attachments.addPhoto');

  protected readonly busy = signal(false);
  protected readonly urls = signal<Record<string, string | null>>({});
  protected readonly canAdd = computed(() => !this.disabled() && this.photos().length < this.max());

  constructor() {
    effect(() => {
      for (const photo of this.photos()) {
        if (!(photo.id in this.urls())) {
          void this.store.resolveUrl(photo).then((url) => this.urls.update((map) => ({ ...map, [photo.id]: url })));
        }
      }
    });
  }

  protected async add(): Promise<void> {
    this.busy.set(true);
    try {
      const result = await this.camera.capture(this.kind());
      if (result.ok) {
        this.photos.update((list) => [...list, result.attachment]);
        this.toast.show('attachments.savedOnDevice', 'info');
      } else if (result.reason !== 'cancelled') {
        this.toast.show(`attachments.errors.${result.reason}`, 'warning');
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected remove(photo: AttachmentRef): void {
    // Files are kept until the record is saved; removing only detaches the reference.
    this.photos.update((list) => list.filter((candidate) => candidate.id !== photo.id));
  }
}
