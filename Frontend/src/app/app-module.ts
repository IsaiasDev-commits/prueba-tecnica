import { HTTP_INTERCEPTORS, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { LOCALE_ID, NgModule, provideBrowserGlobalErrorListeners, provideZoneChangeDetection } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es-EC';
import { BrowserModule } from '@angular/platform-browser';

import { AppRoutingModule } from './app-routing-module';
import { App } from './app';
import { AuthInterceptor, ErrorInterceptor, LoadingInterceptor } from './core/interceptors/interceptors';
import { UtcDatesInterceptor } from './core/interceptors/utc-dates';
import { LoadingComponent, MainLayoutComponent, ToastsComponent } from './layout/layout.components';
import { SharedModule } from './shared/shared.module';

registerLocaleData(localeEs);

@NgModule({
  declarations: [App, MainLayoutComponent, ToastsComponent, LoadingComponent],
  imports: [BrowserModule, SharedModule, AppRoutingModule],
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideHttpClient(withInterceptorsFromDi()),
    // Orden: cabeceras/JWT → loading → manejo de errores → fechas UTC de las respuestas
    { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
    { provide: HTTP_INTERCEPTORS, useClass: LoadingInterceptor, multi: true },
    { provide: HTTP_INTERCEPTORS, useClass: ErrorInterceptor, multi: true },
    { provide: HTTP_INTERCEPTORS, useClass: UtcDatesInterceptor, multi: true },
    { provide: LOCALE_ID, useValue: 'es-EC' },
  ],
  bootstrap: [App],
})
export class AppModule {}
