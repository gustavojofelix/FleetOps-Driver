import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AppBootstrap } from './core/services/app-bootstrap.service';
import { ConfirmationDialog } from './shared/components/confirmation-dialog/confirmation-dialog';
import { ErrorState } from './shared/components/error-state/error-state';
import { ToastHost } from './shared/components/toast-host/toast-host';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ConfirmationDialog, ToastHost, ErrorState],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly bootstrap = inject(AppBootstrap);

  protected reload(): void {
    window.location.reload();
  }
}
