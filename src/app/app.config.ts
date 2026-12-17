import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling, withViewTransitions } from '@angular/router';
import { routes } from './app.routes';
import { AppBootstrap } from './core/services/app-bootstrap.service';
import { provideMockDataAccess, providePlatformServices, provideSupabaseDataAccess } from './data-access/providers';
import { environment } from '../environments/environment';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      withInMemoryScrolling({ scrollPositionRestoration: 'top' }),
      withViewTransitions({ skipInitialTransition: true }),
    ),
    providePlatformServices(),
    environment.backend ? provideSupabaseDataAccess() : provideMockDataAccess(),
    provideAppInitializer(() => inject(AppBootstrap).init()),
  ],
};
