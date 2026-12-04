import { Component, OnInit, inject, signal } from '@angular/core';
import { AuthService, LoadingService, ToastService } from '../core/services/core.services';

/** Estructura principal: sidebar con el menú cargado desde la base de datos según el rol. */
@Component({
  selector: 'app-main-layout',
  standalone: false,
  template: `
    <div class="app-shell" [class.sidebar-open]="sidebarOpen()">
      <aside class="sidebar d-flex flex-column">
        <a class="brand d-flex align-items-center gap-2 px-3" routerLink="/home">
          <i class="bi bi-wifi fs-4"></i><span class="fw-semibold">InternetCash</span>
        </a>
        <nav class="flex-grow-1 py-2">
          @if (menuError()) {
            <div class="px-3 small text-warning">No se pudo cargar el menú.
              <button class="btn btn-link btn-sm p-0" (click)="loadMenu()">Reintentar</button></div>
          }
          @for (item of auth.menu(); track item.menuId) {
            <a class="nav-item d-flex align-items-center gap-2" [routerLink]="item.route" routerLinkActive="active"
               (click)="sidebarOpen.set(false)">
              <i class="bi" [ngClass]="item.icon"></i><span>{{ item.title }}</span>
            </a>
          }
        </nav>
        <div class="px-3 py-3 border-top border-secondary-subtle small text-white-50">
          <div class="text-white">{{ auth.user()?.fullName }}</div>
          <div>{{ auth.user()?.rolName }}</div>
        </div>
      </aside>
      <div class="sidebar-backdrop" (click)="sidebarOpen.set(false)"></div>
      <div class="main d-flex flex-column">
        <header class="topbar d-flex align-items-center justify-content-between px-3">
          <button class="btn btn-outline-secondary btn-sm d-lg-none" (click)="sidebarOpen.set(!sidebarOpen())" aria-label="Menú">
            <i class="bi bi-list"></i>
          </button>
          <span class="text-muted small d-none d-md-inline">Gestión de caja · Servicios de internet</span>
          <div class="d-flex align-items-center gap-3">
            <span class="small"><i class="bi bi-person-circle me-1"></i>{{ auth.user()?.username }}</span>
            <button class="btn btn-sm btn-outline-danger" (click)="auth.logout()"><i class="bi bi-box-arrow-right me-1"></i>Salir</button>
          </div>
        </header>
        <main class="content flex-grow-1 p-3 p-md-4">
          <router-outlet></router-outlet>
        </main>
      </div>
    </div>`,
})
export class MainLayoutComponent implements OnInit {
  readonly auth = inject(AuthService);
  readonly sidebarOpen = signal(false);
  readonly menuError = signal(false);

  ngOnInit(): void {
    this.loadMenu();
  }

  loadMenu(): void {
    this.menuError.set(false);
    this.auth.loadMenu().subscribe({ error: () => this.menuError.set(true) });
  }
}

@Component({
  selector: 'app-toasts',
  standalone: false,
  template: `
    <div class="toast-container position-fixed top-0 end-0 p-3">
      @for (t of toast.toasts(); track t.id) {
        <div class="toast show align-items-center border-0 mb-2" [ngClass]="'text-bg-' + t.type" role="alert" aria-live="assertive">
          <div class="d-flex">
            <div class="toast-body">
              <strong class="d-block">{{ t.title }}</strong>
              {{ t.message }}
              @if (t.details?.length) {
                <ul class="mb-0 mt-1 ps-3 small">@for (d of t.details; track $index) { <li>{{ d }}</li> }</ul>
              }
            </div>
            <button type="button" class="btn-close btn-close-white me-2 m-auto" aria-label="Cerrar" (click)="toast.dismiss(t.id)"></button>
          </div>
        </div>
      }
    </div>`,
})
export class ToastsComponent {
  readonly toast = inject(ToastService);
}

@Component({
  selector: 'app-loading',
  standalone: false,
  template: `
    @if (loading.loading()) {
      <div class="loading-overlay d-flex flex-column align-items-center justify-content-center">
        <div class="spinner-border text-primary" role="status"></div>
        <span class="mt-2 fw-semibold text-primary">Procesando…</span>
      </div>
    }`,
})
export class LoadingComponent {
  readonly loading = inject(LoadingService);
}
