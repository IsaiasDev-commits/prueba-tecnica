import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { TitleStrategy, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { MenuItem } from '../../core/models/models';
import { AuthService } from '../../core/services/auth.service';
import { AppTitleStrategy } from '../../core/services/title.strategy';
import { initials } from '../../shared/utils/text';
import { LogoComponent } from '../../shared/components/logo/logo.component';
import { NgClass } from '@angular/common';
import { IconComponent } from '../../shared/components/icon/icon.component';

const COLLAPSED_KEY = 'ic.sidebar.collapsed';

/** Categoría visual de una opción del menú según el módulo de su ruta (el menú en sí proviene de la BD). */
function categoryOf(route: string): string {
  if (route.startsWith('/admin')) return 'Administración';
  if (route.startsWith('/manager')) return 'Gestión';
  if (route.startsWith('/cashier')) return 'Caja';
  if (route.startsWith('/reports')) return 'Reportes';
  return 'General';
}

/** Estructura principal: sidebar contraíble con el menú cargado desde la base de datos según el rol. */
@Component({
  selector: 'app-main-layout',
  templateUrl: './main-layout.component.html',
  imports: [
    RouterLink,
    LogoComponent,
    RouterLinkActive,
    NgClass,
    IconComponent,
    RouterOutlet,
  ],
})
export class MainLayoutComponent implements OnInit {
  readonly auth = inject(AuthService);
  readonly titles = inject(TitleStrategy) as AppTitleStrategy;
  readonly sidebarOpen = signal(false);
  readonly menuError = signal(false);
  readonly collapsed = signal(this.readCollapsed());

  /**
   * Opciones del menú (BD) agrupadas por categoría: los grupos aparecen en el orden de su primera opción y, dentro de
   * cada grupo, las opciones respetan el orden de la BD (una opción nueva se une a su grupo aunque su orden sea mayor).
   */
  readonly groups = computed(() => {
    const groups: { name: string; items: MenuItem[] }[] = [];
    for (const item of this.auth.menu()) {
      const name = categoryOf(item.route);
      const group = groups.find(g => g.name === name);
      if (group) group.items.push(item);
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
