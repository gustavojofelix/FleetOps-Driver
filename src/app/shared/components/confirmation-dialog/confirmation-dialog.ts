import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, signal, viewChild } from '@angular/core';
import { DialogService } from '../../../core/services/dialog.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

/**
 * Single modal rendered at the root. Uses the native <dialog> element for focus
 * containment, Escape handling and screen-reader semantics.
 */
@Component({
  selector: 'app-confirmation-dialog',
  imports: [TranslatePipe],
  templateUrl: './confirmation-dialog.html',
  styleUrl: './confirmation-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConfirmationDialog {
  private readonly dialogs = inject(DialogService);
  private readonly dialogRef = viewChild<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly request = computed(() => this.dialogs.active()?.request ?? null);
  protected readonly choice = signal<string | null>(null);
  protected readonly note = signal('');
  protected readonly canConfirm = computed(() => {
    const request = this.request();
    if (!request) {
      return false;
    }
    if (request.choices?.length && !this.choice()) {
      return false;
    }
    return !request.noteRequired || this.note().trim().length >= 3;
  });

  constructor() {
    effect(() => {
      const element = this.dialogRef()?.nativeElement;
      const request = this.request();
      if (!element) {
        return;
      }
      if (request && !element.open) {
        this.choice.set(null);
        this.note.set('');
        if (typeof element.showModal === 'function') {
          element.showModal();
        } else {
          element.setAttribute('open', '');
        }
      } else if (!request && element.open) {
        if (typeof element.close === 'function') {
          element.close();
        } else {
          element.removeAttribute('open');
        }
      }
    });
  }

  protected confirm(): void {
    if (this.canConfirm()) {
      this.dialogs.close({ confirmed: true, choice: this.choice(), note: this.note().trim() });
    }
  }

  protected cancel(): void {
    this.dialogs.close({ confirmed: false, choice: null, note: '' });
  }

  protected onNoteInput(event: Event): void {
    this.note.set((event.target as HTMLTextAreaElement).value);
  }
}
