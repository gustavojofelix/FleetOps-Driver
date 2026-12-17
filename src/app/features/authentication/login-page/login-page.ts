import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { Router } from '@angular/router';
import { APP_CONFIG } from '../../../core/config/app-config';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { AppSessionService } from '../../../core/services/app-session.service';
import { AuthFailure } from '../../../data-access/repositories/auth.repository';
import { isValidPin, loginPhone } from '../../../data-access/supabase/login-alias';
import { Icon } from '../../../shared/components/icon/icon';
import { LanguageSwitch } from '../../../shared/components/language-switch/language-switch';
import { PrimaryActionButton } from '../../../shared/components/primary-action-button/primary-action-button';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

interface DemoAccountHint {
  email: string;
  name: string;
  organization: string;
}

/** Documented demo accounts (also listed in README). Shown only in demo mode. */
const DEMO_ACCOUNTS: readonly DemoAccountHint[] = [
  { email: 'armando@pungwe.demo', name: 'Armando Tembe', organization: 'Transportes Pungwe' },
  { email: 'celeste@pungwe.demo', name: 'Celeste Machava', organization: 'Transportes Pungwe' },
  { email: 'faizal@lumbo.demo', name: 'Faizal Ussene', organization: 'Lumbo Logística' },
];
export const DEMO_PASSWORD = 'demo1234';

const phoneNumber = (control: AbstractControl<string>): ValidationErrors | null =>
  loginPhone(control.value) ? null : { phone: true };
const pin = (control: AbstractControl<string>): ValidationErrors | null =>
  isValidPin(control.value) ? null : { pin: true };

const FAILURE_KEYS: Record<AuthFailure, TranslationKey> = {
  invalidCredentials: 'login.errors.invalidCredentials',
  noDriverAccess: 'login.errors.noDriverAccess',
  unavailable: 'login.errors.unavailable',
};

/**
 * Sign-in. With the backend a driver uses their phone number and the PIN the company gave them;
 * the demo build keeps its documented e-mail accounts.
 */
@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, Icon, LanguageSwitch, PrimaryActionButton, TranslatePipe],
  templateUrl: './login-page.html',
  styleUrl: './login-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginPage {
  private readonly session = inject(AppSessionService);
  private readonly router = inject(Router);
  protected readonly demoMode = inject(APP_CONFIG).demoMode;
  protected readonly demoAccounts = DEMO_ACCOUNTS;
  protected readonly demoPassword = DEMO_PASSWORD;

  protected readonly form = inject(FormBuilder).nonNullable.group({
    identifier: [
      '',
      this.demoMode ? [Validators.required, Validators.email] : [Validators.required, phoneNumber],
    ],
    secret: [
      '',
      this.demoMode ? [Validators.required, Validators.minLength(4)] : [Validators.required, pin],
    ],
  });
  protected readonly busy = signal(false);
  protected readonly failure = signal<AuthFailure | null>(null);
  protected readonly showSecret = signal(false);
  protected readonly submitted = signal(false);

  protected useDemoAccount(account: DemoAccountHint): void {
    this.form.setValue({ identifier: account.email, secret: DEMO_PASSWORD });
    this.failure.set(null);
  }

  protected async submit(): Promise<void> {
    this.submitted.set(true);
    if (this.form.invalid || this.busy()) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    this.failure.set(null);
    try {
      const { identifier, secret } = this.form.getRawValue();
      const result = await this.session.signIn(identifier, secret);
      if (result.ok) {
        // The password or PIN is not kept anywhere after this point.
        this.form.reset();
        // A driver with a PIN from the company is sent on to choose their own.
        await this.router.navigateByUrl('/home');
      } else {
        this.failure.set(result.error);
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected showError(control: 'identifier' | 'secret'): boolean {
    const field = this.form.controls[control];
    return field.invalid && (field.touched || this.submitted());
  }

  protected failureKey(error: AuthFailure): TranslationKey {
    if (error === 'invalidCredentials' && !this.demoMode) {
      return 'login.errors.invalidPhoneOrPin';
    }
    return FAILURE_KEYS[error];
  }
}
