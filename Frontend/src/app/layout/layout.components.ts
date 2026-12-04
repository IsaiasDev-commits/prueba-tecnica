import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { TitleStrategy } from '@angular/router';
import { MenuItem } from '../core/models/models';
import { AuthService, LoadingService, ToastService } from '../core/services/core.services';
import { AppTitleStrategy } from '../core/services/title.strategy';

const COLLAPSED_KEY = 'ic.sidebar.collapsed';

/** Categoría visual de una opción del menú según el módulo de su ruta (el menú en sí proviene de la BD). */
function categoryOf(route: string): string {
  if (route.startsWith('/admin')) return 'Administración';
  if (route.startsWith('/manager')) return 'Gestión';
  if (route.startsWith('/cashier')) return 'Caja';
  return 'General';
}

/** Estructura principal: sidebar contraíble con el menú cargado desde la base de datos según el rol. */
@Component({
  selector: 'app-main-layout',
  standalone: false,
  template: `
    <a class="skip-link" href="#contenido">Saltar al contenido</a>
    <div class="app-shell" [class.sidebar-open]="sidebarOpen()" [class.is-collapsed]="collapsed()">
      <aside class="sidebar" aria-label="Navegación principal">
        <div class="sidebar-inner">
          <a class="brand" routerLink="/home" aria-label="InternetCash, ir al inicio">
            <app-logo [size]="34" tone="light" tagline="Gestión de caja" />
          </a>
          <nav class="sidebar-nav">
            @if (menuError()) {
              <div class="px-3 small text-warning">No se pudo cargar el menú.
                <button class="btn btn-link btn-sm p-0 text-warning" (click)="loadMenu()">Reintentar</button></div>
            }
            @for (group of groups(); track group.name) {
              <div class="nav-group-label">{{ group.name }}</div>
              @for (item of group.items; track item.menuId) {
                <a class="nav-item" [routerLink]="item.route" routerLinkActive="active" ariaCurrentWhenActive="page"
                   [attr.data-tooltip]="item.title" [attr.aria-label]="collapsed() ? item.title : null" (click)="sidebarOpen.set(false)">
                  <i class="bi" [ngClass]="item.icon" aria-hidden="true"></i><span class="nav-label">{{ item.title }}</span>
                </a>
              }
            }
          </nav>
          <div class="sidebar-footer">
            <span class="avatar avatar-dark" aria-hidden="true">{{ initials() }}</span>
            <div class="who"><div class="name">{{ auth.user()?.fullName }}</div><div>{{ roleLabel() }}</div></div>
            <button type="button" class="collapse-toggle" (click)="toggleCollapsed()" [attr.aria-expanded]="!collapsed()"
                    [attr.aria-label]="collapsed() ? 'Expandir menú lateral' : 'Contraer menú lateral'"
                    [attr.data-tooltip]="collapsed() ? 'Expandir menú' : null">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
            </button>
          </div>
        </div>
      </aside>
      <div class="sidebar-backdrop" (click)="sidebarOpen.set(false)"></div>

      <div class="main">
        <header class="topbar">
          <div class="d-flex align-items-center gap-2 min-w-0">
            <button class="btn btn-sm btn-outline-secondary d-lg-none" (click)="sidebarOpen.set(!sidebarOpen())"
                    [attr.aria-expanded]="sidebarOpen()" aria-label="Abrir menú"><app-icon name="menu" [size]="18" /></button>
            <nav class="breadcrumb-lite" aria-label="Ubicación">
              <a routerLink="/home" class="text-muted-2 d-none d-sm-inline">InternetCash</a>
              <span class="sep d-none d-sm-inline" aria-hidden="true">/</span>
              @if (currentCategory()) { <span class="d-none d-md-inline">{{ currentCategory() }}</span><span class="sep d-none d-md-inline" aria-hidden="true">/</span> }
              <span class="current" aria-current="page">{{ titles.current() }}</span>
            </nav>
          </div>
          <div class="topbar-user">
            <div class="meta d-none d-md-block">
              <div class="name">{{ auth.user()?.fullName }}</div>
              <div class="d-flex align-items-center justify-content-end gap-1">
                <span class="text-muted-2">{{ auth.user()?.username }}</span><span class="role-chip">{{ roleLabel() }}</span>
              </div>
            </div>
            <span class="avatar" aria-hidden="true">{{ initials() }}</span>
            <button class="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1" (click)="auth.logout()">
              <app-icon name="logout" [size]="15" /><span class="d-none d-sm-inline">Cerrar sesión</span><span class="visually-hidden d-sm-none">Cerrar sesión</span>
            </button>
          </div>
        </header>
        <main id="contenido" class="content" tabindex="-1">
          <router-outlet></router-outlet>
        </main>
      </div>
    </div>`,
})
export class MainLayoutComponent implements OnInit {
  readonly auth = inject(AuthService);
  readonly titles = inject(TitleStrategy) as AppTitleStrategy;
  readonly sidebarOpen = signal(false);
  readonly menuError = signal(false);
  readonly collapsed = signal(this.readCollapsed());

  /** Opciones del menú (BD) agrupadas por categoría, respetando el orden definido en la BD. */
  readonly groups = computed(() => {
    const groups: { name: string; items: MenuItem[] }[] = [];
    for (const item of this.auth.menu()) {
      const name = categoryOf(item.route);
      const last = groups[groups.length - 1];
      if (last && last.name === name) last.items.push(item);
      else groups.push({ name, items: [item] });
    }
    return groups;
  });

  readonly currentCategory = computed(() => {
    const title = this.titles.current();
    const item = this.auth.menu().find(m => m.title === title);
    const category = item ? categoryOf(item.route) : '';
    return category === 'General' ? '' : category;
  });

  readonly roleLabel = computed(() => {
    switch (this.auth.role()) {
      case 'ADMINISTRADOR': return 'Administrador';
      case 'GESTOR': return 'Gestor';
      case 'CAJERO': return 'Cajero';
      default: return '';
    }
  });

  readonly initials = computed(() =>
    (this.auth.user()?.fullName ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]!.toUpperCase()).join(''));

  ngOnInit(): void {
    this.loadMenu();
  }

  loadMenu(): void {
    this.menuError.set(false);
    this.auth.loadMenu().subscribe({ error: () => this.menuError.set(true) });
  }

  toggleCollapsed(): void {
    this.collapsed.update(v => !v);
    try { localStorage.setItem(COLLAPSED_KEY, this.collapsed() ? '1' : '0'); } catch { /* almacenamiento no disponible */ }
  }

  private readCollapsed(): boolean {
    try { return localStorage.getItem(COLLAPSED_KEY) === '1'; } catch { return false; }
  }
}

@Component({
  selector: 'app-toasts',
  standalone: false,
  template: `
    <div class="toast-stack" role="status" aria-live="polite">
      @for (t of toast.toasts(); track t.id) {
        <div class="toast app-toast show" [ngClass]="'toast-' + t.type" role="alert">
          <span class="toast-ico"><app-icon [name]="icon(t.type)" [size]="18" /></span>
          <div>
            <div class="toast-title">{{ t.title }}</div>
            <div class="toast-msg">{{ t.message }}</div>
            @if (t.details?.length) {
              <ul class="mb-0 mt-1 ps-3 toast-msg">@for (d of t.details; track $index) { <li>{{ d }}</li> }</ul>
            }
          </div>
          <button type="button" class="btn-close" aria-label="Cerrar notificación" (click)="toast.dismiss(t.id)"></button>
        </div>
      }
    </div>`,
})
export class ToastsComponent {
  readonly toast = inject(ToastService);
  icon(type: string): string {
    return type === 'success' ? 'check' : type === 'danger' ? 'error' : type === 'warning' ? 'alert' : 'info';
  }
}

@Component({
  selector: 'app-loading',
  standalone: false,
  template: `
    @if (loading.loading()) {
      <div class="loading-bar" aria-hidden="true"></div>
      <div class="loading-overlay" role="status" aria-live="polite">
        <div class="loading-box"><span class="spinner-border spinner-border-sm text-secondary" aria-hidden="true"></span>Procesando…</div>
      </div>
    }`,
})
export class LoadingComponent {
  readonly loading = inject(LoadingService);
}
