import { Component, NgModule, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { forkJoin } from 'rxjs';
import { OperationIndicators, Payment, Turn, UserIndicators } from '../../core/models/models';
import { DashboardApi, PaymentsApi, TurnsApi } from '../../core/services/api.services';
import { ToastService } from '../../core/services/core.services';
import { CHART_COLORS, ChartItem } from '../../shared/components/ui-components';
import { SharedModule } from '../../shared/shared.module';

function isoDate(d: Date): string {
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

/** Fecha local (AAAA-MM-DD) de una marca de tiempo UTC devuelta por la API. */
function localDay(value: string): string {
  return isoDate(new Date(value));
}

const STATUS_COLORS: Record<string, string> = { ACT: '#16A34A', PEN: '#D97706', BLO: '#DC2626', INA: '#94A3B8' };

type CashierMetric = 'turns' | 'amount' | 'contracts';
type ManagerMetric = 'assigned' | 'attended' | 'users';
type DetailTab = 'cashes' | 'cashiers' | 'managers' | 'sessions';

@Component({
  selector: 'app-dashboard',
  standalone: false,
  template: `
    <header class="page-header">
      <div>
        <div class="eyebrow">Administración</div>
        <h1 class="page-title">Dashboard</h1>
        <p class="page-subtitle">Indicadores de usuarios y de la operación de cajas calculados con la información registrada en el sistema.</p>
      </div>
      <form class="d-flex flex-wrap gap-2 align-items-end" [formGroup]="filter" (ngSubmit)="loadOperations()" aria-label="Filtro por fechas">
        <div>
          <label class="form-label small mb-1" for="dash-from">Desde</label>
          <input id="dash-from" type="date" class="form-control form-control-sm" formControlName="from" />
        </div>
        <div>
          <label class="form-label small mb-1" for="dash-to">Hasta</label>
          <input id="dash-to" type="date" class="form-control form-control-sm" formControlName="to" />
        </div>
        <button class="btn btn-sm btn-primary" type="submit">Filtrar</button>
        <button class="btn btn-sm btn-outline-secondary" type="button" (click)="loadUsers(); loadOperations()">Actualizar</button>
      </form>
    </header>

    <!-- ===== Indicadores de usuarios ===== -->
    <h2 class="form-section-title">Usuarios</h2>
    @if (users(); as u) {
      <div class="kpi-grid">
        <app-kpi tone="green" label="Usuarios activos" [value]="u.active" [hint]="u.totalUsers + ' registrados en total'" />
        <app-kpi tone="teal" label="Sesión activa" [value]="u.activeSessions" [hint]="u.withoutSession + ' activos sin sesión'" />
        <app-kpi tone="amber" label="Pendientes de aprobación" [value]="u.pending" />
        <app-kpi tone="red" label="Bloqueados" [value]="u.blocked" />
        <app-kpi tone="slate" label="Inactivos" [value]="u.inactive" [hint]="u.deleted + ' eliminados'" />
        <app-kpi tone="blue" label="Ingresos hoy" [value]="u.loginsToday" hint="Usuarios que iniciaron sesión" />
      </div>
    } @else { <section class="panel"><app-skeleton [rows]="3" /></section> }

    <!-- ===== Indicadores de operación del periodo ===== -->
    <h2 class="form-section-title mt-2">Operación del periodo
      @if (ops(); as o) { <span class="text-lowercase fw-normal ms-1">({{ o.from | date: 'dd/MM/yyyy' }} – {{ o.to | date: 'dd/MM/yyyy' }})</span> }
    </h2>
    @if (ops(); as o) {
      <div class="kpi-grid">
        <app-kpi tone="feature" label="Recaudación" [value]="(totals().amount | currency: 'USD') ?? ''" [hint]="totals().payments + ' pagos registrados'" />
        <app-kpi tone="green" label="Turnos atendidos" [value]="totals().attended" [hint]="'de ' + totals().created + ' generados'" />
        <app-kpi tone="amber" label="Turnos pendientes" [value]="totals().pending" />
        <app-kpi tone="red" label="Turnos anulados" [value]="totals().cancelled" />
        <app-kpi tone="blue" label="Contratos registrados" [value]="totals().contracts" />
      </div>

      <div class="grid-2 section-gap">
        <section class="panel">
          <div class="panel-header"><h3 class="panel-title">Turnos generados por día</h3><span class="panel-meta">Registros de turnos del periodo</span></div>
          <div class="panel-body">
            @if (dailyLoaded()) { <app-column-chart [items]="turnsByDay()" color="#2563EB" ariaLabel="Turnos generados por día" /> }
            @else { <app-skeleton [rows]="4" /> }
          </div>
        </section>
        <section class="panel">
          <div class="panel-header"><h3 class="panel-title">Recaudación diaria</h3><span class="panel-meta">Suma de pagos registrados por día</span></div>
          <div class="panel-body">
            @if (dailyLoaded()) { <app-column-chart [items]="amountByDay()" color="#0D9488" [currency]="true" ariaLabel="Recaudación diaria en dólares" /> }
            @else { <app-skeleton [rows]="4" /> }
          </div>
        </section>
      </div>

      <div class="grid-2 section-gap">
        <section class="panel">
          <div class="panel-header">
            <h3 class="panel-title">Desempeño de cajeros</h3>
            <div class="segmented" role="group" aria-label="Indicador de cajeros">
              <button type="button" [class.active]="cashierMetric() === 'turns'" [attr.aria-pressed]="cashierMetric() === 'turns'" (click)="cashierMetric.set('turns')">Turnos</button>
              <button type="button" [class.active]="cashierMetric() === 'amount'" [attr.aria-pressed]="cashierMetric() === 'amount'" (click)="cashierMetric.set('amount')">Recaudado</button>
              <button type="button" [class.active]="cashierMetric() === 'contracts'" [attr.aria-pressed]="cashierMetric() === 'contracts'" (click)="cashierMetric.set('contracts')">Contratos</button>
            </div>
          </div>
          <div class="panel-body">
            <app-hbar-chart [items]="cashierChart()" [currency]="cashierMetric() === 'amount'" [color]="cashierMetric() === 'amount' ? '#0D9488' : '#2563EB'"
                            ariaLabel="Desempeño de cajeros" emptyText="Sin actividad de cajeros en el periodo." />
            <div class="small text-muted-2 mt-3">Se muestran los 8 cajeros con mayor valor. Detalle completo en la pestaña «Cajeros».</div>
          </div>
        </section>
        <section class="panel">
          <div class="panel-header">
            <h3 class="panel-title">Desempeño de gestores</h3>
            <div class="segmented" role="group" aria-label="Indicador de gestores">
              <button type="button" [class.active]="managerMetric() === 'assigned'" [attr.aria-pressed]="managerMetric() === 'assigned'" (click)="managerMetric.set('assigned')">Asignados</button>
              <button type="button" [class.active]="managerMetric() === 'attended'" [attr.aria-pressed]="managerMetric() === 'attended'" (click)="managerMetric.set('attended')">Atendidos</button>
              <button type="button" [class.active]="managerMetric() === 'users'" [attr.aria-pressed]="managerMetric() === 'users'" (click)="managerMetric.set('users')">Usuarios</button>
            </div>
          </div>
          <div class="panel-body">
            <app-hbar-chart [items]="managerChart()" color="#7C3AED" ariaLabel="Desempeño de gestores" emptyText="Sin actividad de gestores en el periodo." />
            <div class="small text-muted-2 mt-3">Se muestran los 8 gestores con mayor valor. Detalle completo en la pestaña «Gestores».</div>
          </div>
        </section>
      </div>
    } @else { <section class="panel"><app-skeleton [rows]="6" /></section> }

    <div class="grid-3 section-gap">
      <section class="panel">
        <div class="panel-header"><h3 class="panel-title">Usuarios por estado</h3></div>
        <div class="panel-body">
          @if (users(); as u) { <app-donut-chart [items]="statusChart()" centerLabel="usuarios" ariaLabel="Distribución de usuarios por estado" /> }
          @else { <app-skeleton [rows]="4" /> }
        </div>
      </section>
      <section class="panel">
        <div class="panel-header"><h3 class="panel-title">Tipos de atención</h3><span class="panel-meta">Turnos del periodo</span></div>
        <div class="panel-body">
          @if (ops()) { <app-donut-chart [items]="typeChart()" centerLabel="turnos" ariaLabel="Turnos por tipo de atención" emptyText="Sin turnos en el periodo." /> }
          @else { <app-skeleton [rows]="4" /> }
        </div>
      </section>
      <section class="panel">
        <div class="panel-header"><h3 class="panel-title">Usuarios por rol</h3></div>
        <div class="panel-body">
          @if (users(); as u) { <app-hbar-chart [items]="roleChart()" color="#0F172A" ariaLabel="Usuarios por rol" /> }
          @else { <app-skeleton [rows]="3" /> }
        </div>
      </section>
    </div>

    <!-- ===== Detalle (toda la información disponible, en tablas de altura limitada) ===== -->
    <section class="panel">
      <div class="panel-header">
        <h2 class="panel-title">Detalle</h2>
        <div class="segmented" role="tablist" aria-label="Detalle del dashboard">
          <button type="button" role="tab" [class.active]="tab() === 'cashes'" [attr.aria-selected]="tab() === 'cashes'" (click)="tab.set('cashes')">Cajas <span class="n">{{ ops()?.cashes?.length ?? 0 }}</span></button>
          <button type="button" role="tab" [class.active]="tab() === 'cashiers'" [attr.aria-selected]="tab() === 'cashiers'" (click)="tab.set('cashiers')">Cajeros <span class="n">{{ ops()?.cashiers?.length ?? 0 }}</span></button>
          <button type="button" role="tab" [class.active]="tab() === 'managers'" [attr.aria-selected]="tab() === 'managers'" (click)="tab.set('managers')">Gestores <span class="n">{{ ops()?.managers?.length ?? 0 }}</span></button>
          <button type="button" role="tab" [class.active]="tab() === 'sessions'" [attr.aria-selected]="tab() === 'sessions'" (click)="tab.set('sessions')">Sesiones activas <span class="n">{{ users()?.sessions?.length ?? 0 }}</span></button>
        </div>
      </div>
      <div class="table-scroll" role="tabpanel">
        @switch (tab()) {
          @case ('cashes') {
            <table class="table data-table table-hover table-stack">
              <thead><tr><th>Caja</th><th>Estado</th><th>Cajeros</th><th>En operación por</th><th class="text-end">Turnos</th><th class="text-end">Atendidos</th><th class="text-end">Pendientes</th><th class="text-end">Anulados</th></tr></thead>
              <tbody>
                @for (c of ops()?.cashes ?? []; track c.cashId) {
                  <tr>
                    <td data-label="Caja" class="fw-semibold">{{ c.cashDescription }}</td>
                    <td data-label="Estado"><app-status-badge [status]="c.active ? 'ACT' : 'INA'" [label]="c.active ? 'Activa' : 'Inactiva'" /></td>
                    <td data-label="Cajeros">{{ c.assignedUsers }}/2</td>
                    <td data-label="En operación por">@if (c.currentOperator) { <span class="status status-teal">{{ c.currentOperator }}</span> } @else { — }</td>
                    <td data-label="Turnos" class="text-end">{{ c.turnsCreated }}</td>
                    <td data-label="Atendidos" class="text-end">{{ c.turnsAttended }}</td>
                    <td data-label="Pendientes" class="text-end">{{ c.turnsPending }}</td>
                    <td data-label="Anulados" class="text-end">{{ c.turnsCancelled }}</td>
                  </tr>
                } @empty { <tr class="empty-row"><td colspan="8">No hay cajas registradas.</td></tr> }
              </tbody>
            </table>
          }
          @case ('cashiers') {
            <table class="table data-table table-hover table-stack">
              <thead><tr><th>Cajero</th><th class="text-end">Turnos atendidos</th><th class="text-end">Atenciones</th><th class="text-end">Contratos</th><th class="text-end">Pagos</th><th class="text-end">Recaudado</th></tr></thead>
              <tbody>
                @for (c of ops()?.cashiers ?? []; track c.userId) {
                  <tr><td data-label="Cajero" class="fw-semibold">{{ c.username }}</td><td data-label="Turnos atendidos" class="text-end">{{ c.turnsAttended }}</td>
                    <td data-label="Atenciones" class="text-end">{{ c.attentions }}</td><td data-label="Contratos" class="text-end">{{ c.contractsCreated }}</td>
                    <td data-label="Pagos" class="text-end">{{ c.payments }}</td><td data-label="Recaudado" class="text-end money">{{ c.paymentsAmount | currency: 'USD' }}</td></tr>
                } @empty { <tr class="empty-row"><td colspan="6">Sin cajeros registrados.</td></tr> }
              </tbody>
            </table>
          }
          @case ('managers') {
            <table class="table data-table table-hover table-stack">
              <thead><tr><th>Gestor</th><th class="text-end">Turnos asignados</th><th class="text-end">Atendidos</th><th class="text-end">Usuarios creados</th></tr></thead>
              <tbody>
                @for (m of ops()?.managers ?? []; track m.userId) {
                  <tr><td data-label="Gestor" class="fw-semibold">{{ m.username }}</td><td data-label="Turnos asignados" class="text-end">{{ m.turnsAssigned }}</td>
                    <td data-label="Atendidos" class="text-end">{{ m.turnsAttended }}</td><td data-label="Usuarios creados" class="text-end">{{ m.usersCreated }}</td></tr>
                } @empty { <tr class="empty-row"><td colspan="4">Sin gestores registrados.</td></tr> }
              </tbody>
            </table>
          }
          @case ('sessions') {
            <table class="table data-table table-hover table-stack">
              <thead><tr><th>Usuario</th><th>Rol</th><th>Inicio de sesión</th><th>Última actividad</th></tr></thead>
              <tbody>
                @for (s of users()?.sessions ?? []; track s.userId + s.startDate) {
                  <tr><td data-label="Usuario" class="fw-semibold">{{ s.username }}</td><td data-label="Rol">{{ s.rolName | titlecase }}</td>
                    <td data-label="Inicio de sesión" class="col-date">{{ s.startDate | date: 'short' }}</td><td data-label="Última actividad" class="col-date">{{ s.lastActivity | date: 'shortTime' }}</td></tr>
                } @empty { <tr class="empty-row"><td colspan="4">Sin sesiones activas en los últimos 30 minutos.</td></tr> }
              </tbody>
            </table>
          }
        }
      </div>
    </section>`,
})
export class DashboardComponent implements OnInit {
  private api = inject(DashboardApi);
  private turnsApi = inject(TurnsApi);
  private paymentsApi = inject(PaymentsApi);
  private fb = inject(FormBuilder);
  private toast = inject(ToastService);

  readonly users = signal<UserIndicators | null>(null);
  readonly ops = signal<OperationIndicators | null>(null);
  readonly turns = signal<Turn[]>([]);
  readonly payments = signal<Payment[]>([]);
  readonly dailyLoaded = signal(false);
  readonly cashierMetric = signal<CashierMetric>('turns');
  readonly managerMetric = signal<ManagerMetric>('assigned');
  readonly tab = signal<DetailTab>('cashes');

  filter = this.fb.nonNullable.group({
    from: isoDate(new Date(Date.now() - 30 * 86400000)),
    to: isoDate(new Date()),
  });

  /** Totales del periodo calculados a partir de los indicadores devueltos por la API. */
  readonly totals = computed(() => {
    const o = this.ops();
    const sum = <T>(items: T[] | undefined, f: (i: T) => number) => (items ?? []).reduce((s, i) => s + f(i), 0);
    return {
      created: sum(o?.cashes, c => c.turnsCreated),
      attended: sum(o?.cashes, c => c.turnsAttended),
      pending: sum(o?.cashes, c => c.turnsPending),
      cancelled: sum(o?.cashes, c => c.turnsCancelled),
      contracts: sum(o?.cashiers, c => c.contractsCreated),
      payments: sum(o?.cashiers, c => c.payments),
      amount: sum(o?.cashiers, c => c.paymentsAmount),
    };
  });

  /** Días del rango filtrado (máximo 120 para mantener legible el gráfico). */
  private readonly days = computed(() => {
    const o = this.ops();
    if (!o) return [] as string[];
    const days: string[] = [];
    const end = new Date(`${o.to}T00:00:00`);
    for (let d = new Date(`${o.from}T00:00:00`); d <= end && days.length < 120; d.setDate(d.getDate() + 1)) days.push(isoDate(d));
    return days;
  });

  readonly turnsByDay = computed<ChartItem[]>(() => {
    const counts = new Map<string, number>();
    for (const t of this.turns()) counts.set(t.turnDate, (counts.get(t.turnDate) ?? 0) + 1);
    return this.days().map(d => ({ label: d.slice(8, 10) + '/' + d.slice(5, 7), value: counts.get(d) ?? 0 }));
  });

  readonly amountByDay = computed<ChartItem[]>(() => {
    const sums = new Map<string, number>();
    for (const p of this.payments()) { const d = localDay(p.paymentDate); sums.set(d, (sums.get(d) ?? 0) + p.amount); }
    return this.days().map(d => ({ label: d.slice(8, 10) + '/' + d.slice(5, 7), value: Math.round((sums.get(d) ?? 0) * 100) / 100 }));
  });

  readonly cashierChart = computed<ChartItem[]>(() => {
    const metric = this.cashierMetric();
    const value = (c: { turnsAttended: number; paymentsAmount: number; contractsCreated: number }) =>
      metric === 'amount' ? c.paymentsAmount : metric === 'contracts' ? c.contractsCreated : c.turnsAttended;
    return (this.ops()?.cashiers ?? []).map(c => ({ label: c.username, value: value(c) }))
      .filter(i => i.value > 0).sort((a, b) => b.value - a.value).slice(0, 8);
  });

  readonly managerChart = computed<ChartItem[]>(() => {
    const metric = this.managerMetric();
    return (this.ops()?.managers ?? [])
      .map(m => ({ label: m.username, value: metric === 'attended' ? m.turnsAttended : metric === 'users' ? m.usersCreated : m.turnsAssigned }))
      .filter(i => i.value > 0).sort((a, b) => b.value - a.value).slice(0, 8);
  });

  readonly statusChart = computed<ChartItem[]>(() =>
    (this.users()?.byStatus ?? []).map(s => ({ label: s.label, value: s.count, color: STATUS_COLORS[s.key] })));

  readonly typeChart = computed<ChartItem[]>(() =>
    (this.ops()?.turnsByType ?? []).map((t, i) => ({ label: `${t.key} · ${t.label}`, value: t.count, color: CHART_COLORS[i % CHART_COLORS.length] })));

  readonly roleChart = computed<ChartItem[]>(() =>
    (this.users()?.byRole ?? []).map(r => ({ label: r.label.charAt(0) + r.label.slice(1).toLowerCase(), value: r.count })));

  ngOnInit(): void {
    this.loadUsers();
    this.loadOperations();
  }

  loadUsers(): void { this.api.users().subscribe(u => this.users.set(u)); }

  loadOperations(): void {
    const { from, to } = this.filter.getRawValue();
    if (from && to && from > to) { this.toast.warning('La fecha inicial no puede ser mayor a la final.'); return; }
    this.dailyLoaded.set(false);
    this.api.operations(from || null, to || null).subscribe(o => this.ops.set(o));
    // Evolución diaria: se agrupan por día los turnos y pagos registrados (endpoints existentes de la API).
    forkJoin({ turns: this.turnsApi.list({}), payments: this.paymentsApi.list() }).subscribe({
      next: ({ turns, payments }) => { this.turns.set(turns); this.payments.set(payments); this.dailyLoaded.set(true); },
      error: () => this.dailyLoaded.set(true),
    });
  }
}

@NgModule({
  declarations: [DashboardComponent],
  imports: [SharedModule, RouterModule.forChild([{ path: '', component: DashboardComponent, title: 'Dashboard' }])],
})
export class DashboardModule {}
