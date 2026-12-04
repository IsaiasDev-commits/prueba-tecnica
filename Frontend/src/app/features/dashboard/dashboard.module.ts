import { Component, NgModule, OnInit, inject, signal } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { CountItem, OperationIndicators, UserIndicators } from '../../core/models/models';
import { DashboardApi } from '../../core/services/api.services';
import { ToastService } from '../../core/services/core.services';
import { SharedModule } from '../../shared/shared.module';

function isoDate(d: Date): string {
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

@Component({
  selector: 'app-dashboard',
  standalone: false,
  template: `
    <div class="d-flex justify-content-between align-items-center mb-3">
      <h1 class="h4 mb-0"><i class="bi bi-speedometer2 me-2"></i>Dashboard</h1>
      <button class="btn btn-sm btn-outline-primary" (click)="loadUsers(); loadOperations()"><i class="bi bi-arrow-clockwise me-1"></i>Actualizar</button>
    </div>

    <!-- Indicadores de usuarios -->
    @if (users(); as u) {
      <h2 class="h6 text-uppercase text-muted">Usuarios</h2>
      <div class="row g-3 mb-3">
        @for (k of userKpis(u); track k.label) {
          <div class="col-6 col-md-4 col-xl-2">
            <div class="card border-0 shadow-sm kpi h-100">
              <div class="card-body">
                <div class="d-flex justify-content-between"><span class="small text-muted">{{ k.label }}</span><i class="bi" [ngClass]="k.icon + ' ' + k.color"></i></div>
                <div class="fs-3 fw-bold">{{ k.value }}</div>
              </div>
            </div>
          </div>
        }
      </div>
      <div class="row g-3 mb-4">
        <div class="col-lg-4">
          <div class="card border-0 shadow-sm h-100">
            <div class="card-header bg-white fw-semibold">Por estado</div>
            <div class="card-body">
              @for (s of u.byStatus; track s.key) {
                <div class="d-flex justify-content-between small"><span>{{ s.label }}</span><span>{{ s.count }}</span></div>
                <div class="progress mb-2" style="height: 6px"><div class="progress-bar" [style.width.%]="percent(s.count, u.totalUsers)"></div></div>
              }
            </div>
          </div>
        </div>
        <div class="col-lg-3">
          <div class="card border-0 shadow-sm h-100">
            <div class="card-header bg-white fw-semibold">Por rol</div>
            <ul class="list-group list-group-flush">
              @for (r of u.byRole; track r.key) {
                <li class="list-group-item d-flex justify-content-between"><span>{{ r.label }}</span><span class="badge text-bg-primary">{{ r.count }}</span></li>
              }
            </ul>
          </div>
        </div>
        <div class="col-lg-5">
          <div class="card border-0 shadow-sm h-100">
            <div class="card-header bg-white fw-semibold">Sesiones activas</div>
            <div class="table-responsive">
              <table class="table table-sm mb-0">
                <thead class="table-light"><tr><th>Usuario</th><th>Rol</th><th>Inicio</th><th>Última actividad</th></tr></thead>
                <tbody>
                  @for (s of u.sessions; track s.userId + s.startDate) {
                    <tr><td>{{ s.username }}</td><td>{{ s.rolName }}</td><td>{{ s.startDate | date: 'short' }}</td><td>{{ s.lastActivity | date: 'shortTime' }}</td></tr>
                  } @empty { <tr><td colspan="4" class="text-muted text-center">Sin sesiones activas</td></tr> }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    }

    <!-- Indicadores operativos con filtro de fechas -->
    <div class="d-flex flex-wrap justify-content-between align-items-end gap-2 mb-2">
      <h2 class="h6 text-uppercase text-muted mb-0">Cajas, cajeros y gestores</h2>
      <form class="d-flex flex-wrap gap-2 align-items-end" [formGroup]="filter" (ngSubmit)="loadOperations()">
        <div><label class="form-label small mb-0">Desde</label><input type="date" class="form-control form-control-sm" formControlName="from" /></div>
        <div><label class="form-label small mb-0">Hasta</label><input type="date" class="form-control form-control-sm" formControlName="to" /></div>
        <button class="btn btn-sm btn-primary" type="submit"><i class="bi bi-funnel me-1"></i>Filtrar</button>
      </form>
    </div>
    @if (ops(); as o) {
      <div class="row g-3">
        <div class="col-xl-7">
          <div class="card border-0 shadow-sm h-100">
            <div class="card-header bg-white fw-semibold">Cajas</div>
            <div class="table-responsive">
              <table class="table table-sm table-hover mb-0 align-middle">
                <thead class="table-light"><tr><th>Caja</th><th>Estado</th><th>Cajeros</th><th>En uso por</th><th class="text-end">Turnos</th><th class="text-end">Atendidos</th><th class="text-end">Pendientes</th><th class="text-end">Anulados</th></tr></thead>
                <tbody>
                  @for (c of o.cashes; track c.cashId) {
                    <tr>
                      <td>{{ c.cashDescription }}</td>
                      <td><app-status-badge [status]="c.active ? 'ACT' : 'INA'" [label]="c.active ? 'Activa' : 'Inactiva'" /></td>
                      <td>{{ c.assignedUsers }}/2</td><td>{{ c.currentOperator ?? '—' }}</td>
                      <td class="text-end">{{ c.turnsCreated }}</td><td class="text-end">{{ c.turnsAttended }}</td>
                      <td class="text-end">{{ c.turnsPending }}</td><td class="text-end">{{ c.turnsCancelled }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <div class="col-xl-5">
          <div class="card border-0 shadow-sm h-100">
            <div class="card-header bg-white fw-semibold">Turnos por tipo de atención</div>
            <div class="card-body">
              @for (t of o.turnsByType; track t.key) {
                <div class="d-flex justify-content-between small"><span>{{ t.key }} · {{ t.label }}</span><span>{{ t.count }}</span></div>
                <div class="progress mb-2" style="height: 8px"><div class="progress-bar bg-info" [style.width.%]="percent(t.count, total(o.turnsByType))"></div></div>
              } @empty { <p class="text-muted mb-0">Sin turnos en el periodo.</p> }
            </div>
          </div>
        </div>
        <div class="col-xl-7">
          <div class="card border-0 shadow-sm">
            <div class="card-header bg-white fw-semibold">Cajeros</div>
            <div class="table-responsive">
              <table class="table table-sm mb-0">
                <thead class="table-light"><tr><th>Cajero</th><th class="text-end">Turnos atendidos</th><th class="text-end">Atenciones</th><th class="text-end">Contratos</th><th class="text-end">Pagos</th><th class="text-end">Recaudado</th></tr></thead>
                <tbody>
                  @for (c of o.cashiers; track c.userId) {
                    <tr><td>{{ c.username }}</td><td class="text-end">{{ c.turnsAttended }}</td><td class="text-end">{{ c.attentions }}</td>
                      <td class="text-end">{{ c.contractsCreated }}</td><td class="text-end">{{ c.payments }}</td><td class="text-end">{{ c.paymentsAmount | currency: 'USD' }}</td></tr>
                  } @empty { <tr><td colspan="6" class="text-muted text-center">Sin cajeros</td></tr> }
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <div class="col-xl-5">
          <div class="card border-0 shadow-sm">
            <div class="card-header bg-white fw-semibold">Gestores</div>
            <div class="table-responsive">
              <table class="table table-sm mb-0">
                <thead class="table-light"><tr><th>Gestor</th><th class="text-end">Turnos asignados</th><th class="text-end">Atendidos</th><th class="text-end">Usuarios creados</th></tr></thead>
                <tbody>
                  @for (m of o.managers; track m.userId) {
                    <tr><td>{{ m.username }}</td><td class="text-end">{{ m.turnsAssigned }}</td><td class="text-end">{{ m.turnsAttended }}</td><td class="text-end">{{ m.usersCreated }}</td></tr>
                  } @empty { <tr><td colspan="4" class="text-muted text-center">Sin gestores</td></tr> }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    }`,
})
export class DashboardComponent implements OnInit {
  private api = inject(DashboardApi);
  private fb = inject(FormBuilder);
  private toast = inject(ToastService);

  readonly users = signal<UserIndicators | null>(null);
  readonly ops = signal<OperationIndicators | null>(null);
  filter = this.fb.nonNullable.group({
    from: isoDate(new Date(Date.now() - 30 * 86400000)),
    to: isoDate(new Date()),
  });

  ngOnInit(): void {
    this.loadUsers();
    this.loadOperations();
  }

  loadUsers(): void { this.api.users().subscribe(u => this.users.set(u)); }

  loadOperations(): void {
    const { from, to } = this.filter.getRawValue();
    if (from && to && from > to) { this.toast.warning('La fecha inicial no puede ser mayor a la final.'); return; }
    this.api.operations(from || null, to || null).subscribe(o => this.ops.set(o));
  }

  userKpis(u: UserIndicators) {
    return [
      { label: 'Total', value: u.totalUsers, icon: 'bi-people', color: 'text-primary' },
      { label: 'Sesión activa', value: u.activeSessions, icon: 'bi-circle-fill', color: 'text-success' },
      { label: 'Sin sesión', value: u.withoutSession, icon: 'bi-circle', color: 'text-secondary' },
      { label: 'Bloqueados', value: u.blocked, icon: 'bi-lock-fill', color: 'text-danger' },
      { label: 'Pendientes', value: u.pending, icon: 'bi-hourglass-split', color: 'text-warning' },
      { label: 'Inactivos', value: u.inactive, icon: 'bi-person-slash', color: 'text-muted' },
      { label: 'Ingresos hoy', value: u.loginsToday, icon: 'bi-box-arrow-in-right', color: 'text-info' },
      { label: 'Eliminados', value: u.deleted, icon: 'bi-trash', color: 'text-muted' },
    ];
  }

  percent(value: number, total: number): number { return total > 0 ? Math.round((value / total) * 100) : 0; }
  total(items: CountItem[]): number { return items.reduce((s, i) => s + i.count, 0); }
}

@NgModule({
  declarations: [DashboardComponent],
  imports: [SharedModule, RouterModule.forChild([{ path: '', component: DashboardComponent, title: 'Dashboard' }])],
})
export class DashboardModule {}
