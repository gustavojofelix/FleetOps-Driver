import { inject } from '@angular/core';
import { CanActivateFn, CanDeactivateFn, Router } from '@angular/router';
import { SessionStore } from '../auth/session-store';
import { APP_CONFIG } from '../config/app-config';
import { DialogService } from '../services/dialog.service';
import { OnboardingService } from '../services/onboarding.service';

/** Requires a signed-in driver. UI-only gate; real authorisation is enforced by the backend. */
export const authGuard: CanActivateFn = () => {
  const session = inject(SessionStore).session();
  if (!session) {
    return inject(Router).createUrlTree(['/login']);
  }
  // The PIN handed over by the company opens nothing but the screen that replaces it.
  return session.mustChangePin ? inject(Router).createUrlTree(['/change-pin']) : true;
};

/** The screen where a driver replaces the PIN the company handed over. */
export const pinChangeGuard: CanActivateFn = () => {
  const session = inject(SessionStore).session();
  if (!session) {
    return inject(Router).createUrlTree(['/login']);
  }
  return session.mustChangePin ? true : inject(Router).createUrlTree(['/home']);
};

/**
 * Screens that record or show what the backend does not handle yet. While the app is read-only
 * they are closed, so a driver never fills in something dispatch will not receive.
 */
export const recordingGuard: CanActivateFn = () => (inject(APP_CONFIG).readOnly ? inject(Router).createUrlTree(['/home']) : true);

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
