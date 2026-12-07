import { Injectable, signal } from '@angular/core';
import { TranslationKey, TranslationParams } from '../i18n/translation-key';

export type ToastTone = 'success' | 'info' | 'warning' | 'danger';

export interface Toast {
  id: number;
  messageKey: TranslationKey;
  params?: TranslationParams;
  tone: ToastTone;
}

/** Short, non-blocking feedback announced politely to screen readers. */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private nextId = 1;
  readonly toasts = signal<Toast[]>([]);

  show(messageKey: TranslationKey, tone: ToastTone = 'success', params?: TranslationParams, durationMs = 4000): void {
    const toast: Toast = { id: this.nextId++, messageKey, params, tone };
    this.toasts.update((list) => [...list.slice(-2), toast]);
    setTimeout(() => this.dismiss(toast.id), durationMs);
  }

  dismiss(id: number): void {
    this.toasts.update((list) => list.filter((toast) => toast.id !== id));
  }
}
