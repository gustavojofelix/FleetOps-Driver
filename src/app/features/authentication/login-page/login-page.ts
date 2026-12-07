import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { APP_CONFIG } from '../../../core/config/app-config';
import { AppSessionService } from '../../../core/services/app-session.service';
import { Icon } from '../../../shared/components/icon/icon';
import { LanguageSwitch } from '../../../shared/components/language-switch/language-switch';
import { PrimaryActionButton } from '../../../shared/components/primary-action-button/primary-action-button';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { AuthFailure } from '../../../data-access/repositories/auth.repository';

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
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(4)]],
  });
  protected readonly busy = signal(false);
  protected readonly failure = signal<AuthFailure | null>(null);
  protected readonly showPassword = signal(false);
  protected readonly submitted = signal(false);

  protected useDemoAccount(account: DemoAccountHint): void {
    this.form.setValue({ email: account.email, password: DEMO_PASSWORD });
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
      const { email, password } = this.form.getRawValue();
      const result = await this.session.signIn(email, password);
      if (result.ok) {
        // The password is not kept anywhere after this point.
        this.form.reset();
        await this.router.navigateByUrl('/home');
      } else {
        this.failure.set(result.error);
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected showError(control: 'email' | 'password'): boolean {
    const field = this.form.controls[control];
    return field.invalid && (field.touched || this.submitted());
  }
}
