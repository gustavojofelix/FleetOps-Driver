import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { Router } from '@angular/router';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { AppSessionService } from '../../../core/services/app-session.service';
import { PinChangeFailure } from '../../../data-access/repositories/auth.repository';
import { isValidPin } from '../../../data-access/supabase/login-alias';
import { Icon } from '../../../shared/components/icon/icon';
import { PrimaryActionButton } from '../../../shared/components/primary-action-button/primary-action-button';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

const pin = (control: AbstractControl<string>): ValidationErrors | null =>
  isValidPin(control.value) ? null : { pin: true };

const FAILURE_KEYS: Record<PinChangeFailure, TranslationKey> = {
  samePin: 'changePin.errors.samePin',
  rejected: 'changePin.errors.rejected',
  unavailable: 'changePin.errors.unavailable',
};

/**
 * First sign-in after the company gave (or reset) app access: the driver replaces the PIN that
 * was handed over with one only they know. Nothing else opens until that is done.
 */
@Component({
  selector: 'app-change-pin-page',
  imports: [ReactiveFormsModule, Icon, PrimaryActionButton, TranslatePipe],
  templateUrl: './change-pin-page.html',
  styleUrl: '../login-page/login-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChangePinPage {
  private readonly session = inject(AppSessionService);
  private readonly router = inject(Router);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    pin: ['', [Validators.required, pin]],
    confirmation: ['', [Validators.required]],
  });
  protected readonly busy = signal(false);
  protected readonly failure = signal<PinChangeFailure | null>(null);
  protected readonly submitted = signal(false);

  protected get mismatch(): boolean {
    const { pin: chosen, confirmation } = this.form.getRawValue();
    return confirmation.length > 0 && chosen !== confirmation;
  }

  protected async submit(): Promise<void> {
    this.submitted.set(true);
    if (this.form.invalid || this.mismatch || this.busy()) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    this.failure.set(null);
    try {
      const result = await this.session.changePin(this.form.getRawValue().pin);
      if (result.ok) {
        this.form.reset();
        await this.router.navigateByUrl('/home');
      } else {
        this.failure.set(result.error);
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected async signOut(): Promise<void> {
    await this.session.signOut();
    await this.router.navigateByUrl('/login');
  }

  protected showError(control: 'pin' | 'confirmation'): boolean {
    const field = this.form.controls[control];
    return (
      (field.invalid || (control === 'confirmation' && this.mismatch)) &&
      (field.touched || this.submitted())
    );
  }

  protected failureKey(error: PinChangeFailure): TranslationKey {
    return FAILURE_KEYS[error];
  }
}
