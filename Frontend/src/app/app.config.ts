import { HTTP_INTERCEPTORS, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { ApplicationConfig, LOCALE_ID, inject, provideAppInitializer, provideBrowserGlobalErrorListeners, provideZoneChangeDetection } from '@angular/core';
import { TitleStrategy, provideRouter, withComponentInputBinding } from '@angular/router';
import { routes } from './app.routes';
import { AuthInterceptor, ErrorInterceptor, LoadingInterceptor } from './core/interceptors/interceptors';
import { UtcDatesInterceptor } from './core/interceptors/utc-dates';
import { AuthService } from './core/services/auth.service';
import { AppTitleStrategy } from './core/services/title.strategy';

/** Proveedores de la aplicación. */
export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes, withComponentInputBinding()),
    { provide: TitleStrategy, useExisting: AppTitleStrategy },
    provideHttpClient(withInterceptorsFromDi()),
    // Antes de la primera navegación: recupera la sesión con la cookie de refresco (recarga, pestaña nueva).
    provideAppInitializer(() => inject(AuthService).restore()),
    // Orden: cabeceras/JWT → loading → manejo de errores → fechas UTC de las respuestas
    { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
    { provide: HTTP_INTERCEPTORS, useClass: LoadingInterceptor, multi: true },
    { provide: HTTP_INTERCEPTORS, useClass: ErrorInterceptor, multi: true },
    { provide: HTTP_INTERCEPTORS, useClass: UtcDatesInterceptor, multi: true },
    { provide: LOCALE_ID, useValue: 'es-EC' },
  ],
};
