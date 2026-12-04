import { Component, NgModule, OnInit, computed, inject, signal } from '@angular/core';
import { RouterModule } from '@angular/router';
import { HomeSummary, ROLES } from '../../core/models/models';
import { HomeApi, UsersApi } from '../../core/services/api.services';
import { AuthService, ToastService } from '../../core/services/core.services';
import { ConfirmService } from '../../shared/components/ui-components';
import { SharedModule } from '../../shared/shared.module';

@Component({
  selector: 'app-welcome',
  standalone: false,
  template: `
    <header class="page-header">
      <div>
        <div class="eyebrow">{{ today | date: 'EEEE d \\'de\\' MMMM, y' }}</div>
        <h1 class="page-title">Bienvenido, {{ auth.user()?.fullName }}</h1>
        <p class="page-subtitle">{{ roleDescription() }}</p>
      </div>
      <div class="page-actions">
        @if (isCashier()) { <a routerLink="/cashier/cash" class="btn btn-primary">Ir a procesos de caja</a> }
        @if (isManager()) { <a routerLink="/manager/turns" class="btn btn-primary">Generar turnos</a> }
        @if (isAdmin()) { <a routerLink="/dashboard" class="btn btn-primary">Ver dashboard</a> }
      </div>
    </header>

    @if (summary(); as s) {
      <div class="kpi-grid">
        <app-kpi tone="feature" label="Turnos atendidos hoy" [value]="s.turnsAttendedToday" [hint]="s.turnsScope" />
        @if (!isCashier()) {
          <app-kpi tone="amber" label="Pendientes de aprobación" [value]="s.pendingApprovals.length"
                   [hint]="isAdmin() ? 'Usuarios por aprobar' : 'Registrados por usted'" />
        } @else {
          <app-kpi tone="blue" label="Cajas asignadas" [value]="s.assignedCashes.length" [hint]="availableHint()" />
        }
        <app-kpi tone="teal" label="Estado de la cuenta" [value]="s.user.statusDescription" [hint]="'Rol: ' + (s.user.rolName | titlecase)" />
        <app-kpi tone="slate" label="Último acceso" [value]="(s.user.lastLogin | date: 'shortTime') ?? '—'" [hint]="(s.user.lastLogin | date: 'fullDate') ?? ''" />
      </div>

      <div class="row g-3">
        <div class="col-xl-4">
          <section class="panel h-100 mb-0">
            <div class="profile-head">
              <span class="avatar" aria-hidden="true">{{ initials() }}</span>
              <div class="min-w-0">
                <div class="nm">{{ s.user.fullName }}</div>
                <div class="d-flex align-items-center gap-2 small"><span class="text-muted-2">{{ s.user.username }}</span>
                  <app-status-badge [status]="s.user.statusId" [label]="s.user.statusDescription" /></div>
              </div>
            </div>
            <div class="panel-body">
              <dl class="definition-grid">
                <dt>Correo electrónico</dt><dd>{{ s.user.email }}</dd>
                <dt>Rol</dt><dd>{{ s.user.rolName | titlecase }}</dd>
                <dt>Fecha de registro</dt><dd>{{ s.user.creationDate | date: 'medium' }}</dd>
                <dt>Último acceso</dt><dd>{{ (s.user.lastLogin | date: 'medium') ?? '—' }}</dd>
                @if (s.user.createdByUsername) { <dt>Registrado por</dt><dd>{{ s.user.createdByUsername }}</dd> }
                @if (s.user.dateApproval) { <dt>Fecha de aprobación</dt><dd>{{ s.user.dateApproval | date: 'medium' }}</dd> }
              </dl>
            </div>
          </section>
        </div>

        <div class="col-xl-8">
          @if (isCashier()) {
            <section class="panel h-100 mb-0">
              <div class="panel-header"><h2 class="panel-title">Cajas asignadas</h2><span class="count-badge">{{ s.assignedCashes.length }}</span></div>
              <table class="table data-table table-stack">
                <thead><tr><th>Caja</th><th>Estado</th><th>Disponibilidad</th></tr></thead>
                <tbody>
                  @for (c of s.assignedCashes; track c.cashId) {
                    <tr>
                      <td data-label="Caja" class="fw-semibold">{{ c.cashDescription }}</td>
                      <td data-label="Estado"><app-status-badge [status]="c.active ? 'ACT' : 'INA'" [label]="c.active ? 'Activa' : 'Inactiva'" /></td>
                      <td data-label="Disponibilidad">
                        @if (c.sessionUsername) { <span class="status status-teal">Operada por {{ c.sessionUsername }}</span> }
                        @else { <span class="status status-neutral">Disponible</span> }
                      </td>
                    </tr>
                  } @empty {
                    <tr class="empty-row"><td colspan="3"><app-empty-state title="Sin cajas asignadas" message="Solicite la asignación a su gestor." /></td></tr>
                  }
                </tbody>
              </table>
            </section>
          } @else {
            <section class="panel h-100 mb-0">
              <div class="panel-header">
                <h2 class="panel-title">{{ isAdmin() ? 'Usuarios pendientes de aprobación' : 'Mis usuarios pendientes de aprobación' }}</h2>
                <span class="count-badge">{{ s.pendingApprovals.length }}</span>
              </div>
              <div class="table-scroll">
                <table class="table data-table table-stack">
                  <thead><tr><th>Usuario</th><th>Rol</th><th>Registrado por</th><th>Fecha</th>
                    @if (isAdmin()) { <th class="col-actions">Acciones</th> }</tr></thead>
                  <tbody>
                    @for (u of s.pendingApprovals; track u.userId) {
                      <tr>
                        <td data-label="Usuario"><span class="fw-semibold">{{ u.username }}</span><span class="cell-sub">{{ u.fullName }}</span></td>
                        <td data-label="Rol">{{ u.rolName | titlecase }}</td>
                        <td data-label="Registrado por">{{ u.createdByUsername }}</td>
                        <td data-label="Fecha" class="col-date">{{ u.creationDate | date: 'short' }}</td>
                        @if (isAdmin()) {
                          <td class="col-actions">
                            <div class="table-actions">
                              <button class="btn btn-sm btn-teal" (click)="approve(u.userId)">Aprobar</button>
                              <button class="btn btn-sm btn-ghost-danger" (click)="reject(u.userId, u.username)">Rechazar</button>
                            </div>
                          </td>
                        }
                      </tr>
                    } @empty {
                      <tr class="empty-row"><td colspan="5"><app-empty-state title="Sin pendientes" message="No hay usuarios esperando aprobación." /></td></tr>
                    }
                  </tbody>
                </table>
              </div>
            </section>
          }
        </div>
      </div>
    } @else {
      <section class="panel"><app-skeleton [rows]="6" /></section>
    }`,
})
export class WelcomeComponent implements OnInit {
  private api = inject(HomeApi);
  private users = inject(UsersApi);
  readonly auth = inject(AuthService);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);

  readonly summary = signal<HomeSummary | null>(null);
  readonly today = new Date();

  isAdmin = () => this.auth.role() === ROLES.admin;
  isManager = () => this.auth.role() === ROLES.manager;
  isCashier = () => this.auth.role() === ROLES.cashier;

  readonly initials = computed(() =>
    (this.auth.user()?.fullName ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]!.toUpperCase()).join(''));

  readonly roleDescription = computed(() => {
    switch (this.auth.role()) {
      case ROLES.admin: return 'Supervise la operación, apruebe usuarios y administre cajas, servicios y catálogos.';
      case ROLES.manager: return 'Asigne cajeros a las cajas, genere turnos y registre nuevos usuarios.';
      default: return 'Atienda los turnos de su caja: contratos, pagos, cambios de servicio y cancelaciones.';
    }
  });

  readonly availableHint = computed(() => {
    const cashes = this.summary()?.assignedCashes ?? [];
    const free = cashes.filter(c => c.active && !c.sessionUsername).length;
    return `${free} disponible(s) para operar`;
  });

  ngOnInit(): void { this.load(); }

  load(): void {
    this.api.summary().subscribe(s => {
      this.summary.set(s);
      this.auth.refreshUser(s.user);
    });
  }

  approve(id: number): void {
    this.users.approve(id).subscribe(() => { this.toast.success('Usuario aprobado.'); this.load(); });
  }

  async reject(id: number, username: string): Promise<void> {
    const ok = await this.confirm.ask({
      title: 'Rechazar usuario', message: `El usuario ${username} será rechazado y eliminado lógicamente.`,
      confirmText: 'Rechazar', tone: 'danger',
    });
    if (!ok) return;
    this.users.reject(id).subscribe(() => { this.toast.success('Usuario rechazado.'); this.load(); });
  }
}

@NgModule({
  declarations: [WelcomeComponent],
  imports: [SharedModule, RouterModule.forChild([{ path: '', component: WelcomeComponent, title: 'Inicio' }])],
})
export class HomeModule {}
