import { Component, NgModule, OnInit, inject, signal } from '@angular/core';
import { RouterModule } from '@angular/router';
import { HomeSummary, ROLES } from '../../core/models/models';
import { HomeApi, UsersApi } from '../../core/services/api.services';
import { AuthService, ToastService } from '../../core/services/core.services';
import { SharedModule } from '../../shared/shared.module';

@Component({
  selector: 'app-welcome',
  standalone: false,
  template: `
    @if (summary(); as s) {
      <div class="welcome-hero rounded-4 p-4 mb-4 text-white shadow-sm">
        <div class="small opacity-75">{{ today | date: 'fullDate' }}</div>
        <h1 class="h3 fw-semibold mb-1">¡Bienvenido, {{ s.user.fullName }}!</h1>
        <div class="opacity-75">{{ s.user.rolName | titlecase }} · {{ s.user.username }}</div>
      </div>

      <div class="row g-4">
        <div class="col-lg-7">
          <div class="card border-0 shadow-sm h-100">
            <div class="card-header bg-white fw-semibold"><i class="bi bi-person-vcard me-1"></i>Datos del usuario</div>
            <div class="card-body">
              <dl class="row mb-0">
                <dt class="col-sm-4">Usuario</dt><dd class="col-sm-8">{{ s.user.username }}</dd>
                <dt class="col-sm-4">Nombre</dt><dd class="col-sm-8">{{ s.user.fullName }}</dd>
                <dt class="col-sm-4">Correo</dt><dd class="col-sm-8">{{ s.user.email }}</dd>
                <dt class="col-sm-4">Rol</dt><dd class="col-sm-8">{{ s.user.rolName }}</dd>
                <dt class="col-sm-4">Estado</dt>
                <dd class="col-sm-8"><app-status-badge [status]="s.user.statusId" [label]="s.user.statusDescription" /></dd>
                <dt class="col-sm-4">Fecha de registro</dt><dd class="col-sm-8">{{ s.user.creationDate | date: 'medium' }}</dd>
                <dt class="col-sm-4">Último acceso</dt><dd class="col-sm-8">{{ s.user.lastLogin | date: 'medium' }}</dd>
                @if (s.user.createdByUsername) {
                  <dt class="col-sm-4">Creado por</dt><dd class="col-sm-8">{{ s.user.createdByUsername }}</dd>
                }
              </dl>
            </div>
          </div>
        </div>
        <div class="col-lg-5">
          <div class="card border-0 shadow-sm h-100 kpi-card">
            <div class="card-body d-flex flex-column justify-content-center text-center">
              <i class="bi bi-ticket-detailed fs-1 text-primary"></i>
              <div class="display-4 fw-bold">{{ s.turnsAttendedToday }}</div>
              <div class="fw-semibold">Turnos atendidos hoy</div>
              <div class="small text-muted">{{ s.turnsScope }}</div>
            </div>
          </div>
        </div>

        @if (isCashier()) {
          <div class="col-12">
            <div class="card border-0 shadow-sm">
              <div class="card-header bg-white fw-semibold"><i class="bi bi-safe me-1"></i>Mis cajas asignadas</div>
              <div class="card-body">
                @if (s.assignedCashes.length === 0) { <p class="text-muted mb-0">No tiene cajas asignadas. Contacte a su gestor.</p> }
                <div class="row g-3">
                  @for (c of s.assignedCashes; track c.cashId) {
                    <div class="col-md-4">
                      <div class="border rounded-3 p-3">
                        <div class="fw-semibold">{{ c.cashDescription }}</div>
                        <div class="small text-muted">
                          @if (c.sessionUsername) { En uso por {{ c.sessionUsername }} } @else { Disponible }
                        </div>
                      </div>
                    </div>
                  }
                </div>
                <a routerLink="/cashier/cash" class="btn btn-primary btn-sm mt-3"><i class="bi bi-cash-coin me-1"></i>Ir a procesos de caja</a>
              </div>
            </div>
          </div>
        }

        @if (showPending()) {
          <div class="col-12">
            <div class="card border-0 shadow-sm">
              <div class="card-header bg-white fw-semibold d-flex justify-content-between">
                <span><i class="bi bi-hourglass-split me-1"></i>Usuarios pendientes de aprobación</span>
                <span class="badge text-bg-warning">{{ s.pendingApprovals.length }}</span>
              </div>
              <div class="table-responsive">
                <table class="table table-hover align-middle mb-0">
                  <thead class="table-light"><tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Creado por</th><th>Fecha</th>
                    @if (isAdmin()) { <th class="text-end">Acciones</th> }</tr></thead>
                  <tbody>
                    @for (u of s.pendingApprovals; track u.userId) {
                      <tr>
                        <td>{{ u.username }}</td><td>{{ u.fullName }}</td><td>{{ u.rolName }}</td>
                        <td>{{ u.createdByUsername }}</td><td>{{ u.creationDate | date: 'short' }}</td>
                        @if (isAdmin()) {
                          <td class="text-end text-nowrap">
                            <button class="btn btn-sm btn-success me-1" (click)="approve(u.userId)"><i class="bi bi-check-lg"></i> Aprobar</button>
                            <button class="btn btn-sm btn-outline-danger" (click)="reject(u.userId)"><i class="bi bi-x-lg"></i> Rechazar</button>
                          </td>
                        }
                      </tr>
                    } @empty {
                      <tr><td colspan="6" class="text-center text-muted py-3">No hay usuarios pendientes de aprobación.</td></tr>
                    }
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        }
      </div>
    }`,
})
export class WelcomeComponent implements OnInit {
  private api = inject(HomeApi);
  private users = inject(UsersApi);
  private auth = inject(AuthService);
  private toast = inject(ToastService);

  readonly summary = signal<HomeSummary | null>(null);
  readonly today = new Date();

  isAdmin = () => this.auth.role() === ROLES.admin;
  isCashier = () => this.auth.role() === ROLES.cashier;
  showPending = () => this.auth.role() === ROLES.manager || this.auth.role() === ROLES.admin;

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

  reject(id: number): void {
    if (!confirm('¿Rechazar el usuario? Se eliminará lógicamente.')) return;
    this.users.reject(id).subscribe(() => { this.toast.success('Usuario rechazado.'); this.load(); });
  }
}

@NgModule({
  declarations: [WelcomeComponent],
  imports: [SharedModule, RouterModule.forChild([{ path: '', component: WelcomeComponent, title: 'Bienvenida' }])],
})
export class HomeModule {}
