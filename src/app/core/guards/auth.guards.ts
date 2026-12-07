import { inject } from '@angular/core';
import { CanActivateFn, CanDeactivateFn, Router } from '@angular/router';
import { SessionStore } from '../auth/session-store';
import { DialogService } from '../services/dialog.service';
import { OnboardingService } from '../services/onboarding.service';

/** Requires a signed-in driver. UI-only gate; real authorisation is enforced by the backend. */
export const authGuard: CanActivateFn = () => {
  const sessions = inject(SessionStore);
  return sessions.isAuthenticated() ? true : inject(Router).createUrlTree(['/login']);
};

/** Keeps signed-in drivers away from the login screen and sends first-time users to onboarding. */
export const guestGuard: CanActivateFn = () => {
  if (inject(SessionStore).isAuthenticated()) {
    return inject(Router).createUrlTree(['/home']);
  }
  return inject(OnboardingService).completed() ? true : inject(Router).createUrlTree(['/welcome']);
};

export interface HasUnsavedChanges {
  hasUnsavedChanges(): boolean;
}

export const unsavedChangesGuard: CanDeactivateFn<HasUnsavedChanges> = async (component) => {
  if (!component.hasUnsavedChanges()) {
    return true;
  }
  return inject(DialogService).confirm({
    titleKey: 'common.unsaved.title',
    messageKey: 'common.unsaved.message',
    confirmKey: 'common.unsaved.discard',
    cancelKey: 'common.unsaved.keepEditing',
    tone: 'danger',
  });
};
