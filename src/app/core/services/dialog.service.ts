import { Injectable, signal } from '@angular/core';
import { TranslationKey, TranslationParams } from '../i18n/translation-key';

export interface DialogChoice {
  value: string;
  labelKey: TranslationKey;
}

export interface ConfirmationRequest {
  titleKey: TranslationKey;
  messageKey: TranslationKey;
  params?: TranslationParams;
  confirmKey?: TranslationKey;
  cancelKey?: TranslationKey;
  tone?: 'default' | 'danger';
  /** Optional reason choice shown as radio buttons. */
  choices?: DialogChoice[];
  /** Show a free-text field; when `noteRequired`, confirm is disabled until it is filled. */
  withNote?: boolean;
  noteRequired?: boolean;
  noteLabelKey?: TranslationKey;
}

export interface ConfirmationResult {
  confirmed: boolean;
  choice: string | null;
  note: string;
}

interface ActiveDialog {
  request: ConfirmationRequest;
  resolve: (result: ConfirmationResult) => void;
}

/** Promise-based confirmation dialog rendered once by the root `ConfirmationDialog`. */
@Injectable({ providedIn: 'root' })
export class DialogService {
  readonly active = signal<ActiveDialog | null>(null);

  open(request: ConfirmationRequest): Promise<ConfirmationResult> {
    this.active()?.resolve({ confirmed: false, choice: null, note: '' });
    return new Promise((resolve) => {
      this.active.set({ request, resolve });
    });
  }

  async confirm(request: ConfirmationRequest): Promise<boolean> {
    return (await this.open(request)).confirmed;
  }

  close(result: ConfirmationResult): void {
    const dialog = this.active();
    this.active.set(null);
    dialog?.resolve(result);
  }
}
