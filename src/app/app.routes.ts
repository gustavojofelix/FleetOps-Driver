import { Routes } from '@angular/router';
import { authGuard, featureGuard, guestGuard, pinChangeGuard, unsavedChangesGuard } from './core/guards/auth.guards';
import { ShellLayout, ShellRouteData } from './core/layout/shell-layout/shell-layout';

const page = (data: ShellRouteData) => data;

export const routes: Routes = [
  {
    path: 'welcome',
    loadComponent: () => import('./features/onboarding/welcome-page/welcome-page').then((m) => m.WelcomePage),
  },
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/authentication/login-page/login-page').then((m) => m.LoginPage),
  },
  {
    path: 'change-pin',
    canActivate: [pinChangeGuard],
    loadComponent: () => import('./features/authentication/change-pin-page/change-pin-page').then((m) => m.ChangePinPage),
  },
  {
    path: '',
    component: ShellLayout,
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'home' },
      {
        path: 'home',
        data: page({ titleKey: 'home.title' }),
        loadComponent: () => import('./features/home/home-page/home-page').then((m) => m.HomePage),
      },
      {
        path: 'trips',
        children: [
          {
            path: '',
            data: page({ titleKey: 'trips.title' }),
            loadComponent: () => import('./features/trips/trip-list-page/trip-list-page').then((m) => m.TripListPage),
          },
          {
            path: ':tripId',
            data: page({ titleKey: 'trips.details.title', back: true, backFallback: '/trips' }),
            loadComponent: () => import('./features/trips/trip-details-page/trip-details-page').then((m) => m.TripDetailsPage),
          },
          {
            path: ':tripId/briefing',
            data: page({ titleKey: 'ai.briefing.title', back: true, backFallback: '/trips' }),
            loadComponent: () => import('./features/trips/trip-briefing-page/trip-briefing-page').then((m) => m.TripBriefingPage),
          },
          {
            path: ':tripId/delay',
            data: page({ titleKey: 'trips.delay.title', back: true, backFallback: '/trips' }),
            canDeactivate: [unsavedChangesGuard],
            loadComponent: () => import('./features/trips/report-delay-page/report-delay-page').then((m) => m.ReportDelayPage),
          },
          {
            path: ':tripId/inspection',
            canActivate: [featureGuard('inspections')],
            data: page({ titleKey: 'inspection.title', back: true, backFallback: '/trips' }),
            canDeactivate: [unsavedChangesGuard],
            loadComponent: () => import('./features/inspections/inspection-page/inspection-page').then((m) => m.InspectionPage),
          },
          {
            path: ':tripId/delivery',
            canActivate: [featureGuard('proofOfDelivery')],
            data: page({ titleKey: 'delivery.title', back: true, backFallback: '/trips' }),
            canDeactivate: [unsavedChangesGuard],
            loadComponent: () => import('./features/delivery/delivery-page/delivery-page').then((m) => m.DeliveryPage),
          },
        ],
      },
      {
        path: 'expenses',
        canActivate: [featureGuard('expenses')],
        children: [
          {
            path: '',
            data: page({ titleKey: 'expenses.title' }),
            loadComponent: () => import('./features/expenses/expense-list-page/expense-list-page').then((m) => m.ExpenseListPage),
          },
          {
            path: 'new',
            data: page({ titleKey: 'expenses.form.newTitle', back: true, backFallback: '/expenses' }),
            canDeactivate: [unsavedChangesGuard],
            loadComponent: () => import('./features/expenses/expense-form-page/expense-form-page').then((m) => m.ExpenseFormPage),
          },
          {
            path: 'fuel',
            data: page({ titleKey: 'fuel.title', back: true, backFallback: '/expenses' }),
            loadComponent: () => import('./features/fuel/fuel-history-page/fuel-history-page').then((m) => m.FuelHistoryPage),
          },
          {
            path: ':expenseId',
            data: page({ titleKey: 'expenses.detail.title', back: true, backFallback: '/expenses' }),
            loadComponent: () => import('./features/expenses/expense-detail-page/expense-detail-page').then((m) => m.ExpenseDetailPage),
          },
          {
            path: ':expenseId/edit',
            data: page({ titleKey: 'expenses.form.editTitle', back: true, backFallback: '/expenses' }),
            canDeactivate: [unsavedChangesGuard],
            loadComponent: () => import('./features/expenses/expense-form-page/expense-form-page').then((m) => m.ExpenseFormPage),
          },
        ],
      },
      {
        path: 'incidents',
        canActivate: [featureGuard('incidents')],
        children: [
          {
            path: '',
            data: page({ titleKey: 'incidents.title', back: true, backFallback: '/home' }),
            loadComponent: () => import('./features/incidents/incident-list-page/incident-list-page').then((m) => m.IncidentListPage),
          },
          {
            path: 'new',
            data: page({ titleKey: 'incidents.form.title', back: true, backFallback: '/incidents' }),
            canDeactivate: [unsavedChangesGuard],
            loadComponent: () => import('./features/incidents/incident-form-page/incident-form-page').then((m) => m.IncidentFormPage),
          },
          {
            path: ':incidentId',
            data: page({ titleKey: 'incidents.detail.title', back: true, backFallback: '/incidents' }),
            loadComponent: () => import('./features/incidents/incident-detail-page/incident-detail-page').then((m) => m.IncidentDetailPage),
          },
        ],
      },
      {
        path: 'documents',
        canActivate: [featureGuard('documents')],
        data: page({ titleKey: 'documents.title', back: true, backFallback: '/profile' }),
        loadComponent: () => import('./features/documents/document-list-page/document-list-page').then((m) => m.DocumentListPage),
      },
      {
        path: 'notifications',
        canActivate: [featureGuard('notifications')],
        data: page({ titleKey: 'notifications.title' }),
        loadComponent: () =>
          import('./features/notifications/notification-list-page/notification-list-page').then((m) => m.NotificationListPage),
      },
      {
        path: 'profile',
        data: page({ titleKey: 'profile.title' }),
        loadComponent: () => import('./features/profile/profile-page/profile-page').then((m) => m.ProfilePage),
      },
      {
        path: 'settings',
        data: page({ titleKey: 'settings.title', back: true, backFallback: '/profile' }),
        loadComponent: () => import('./features/settings/settings-page/settings-page').then((m) => m.SettingsPage),
      },
      {
        path: 'sync',
        data: page({ titleKey: 'sync.title', back: true, backFallback: '/home' }),
        loadComponent: () => import('./features/sync/sync-center-page/sync-center-page').then((m) => m.SyncCenterPage),
      },
      {
        path: 'location',
        canActivate: [featureGuard('locationSharing')],
        data: page({ titleKey: 'gps.page.title', back: true, backFallback: '/settings' }),
        loadComponent: () => import('./features/location/location-page/location-page').then((m) => m.LocationPage),
      },
    ],
  },
  { path: '**', redirectTo: 'home' },
];
