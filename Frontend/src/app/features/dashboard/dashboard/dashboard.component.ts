import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { OperationIndicators, UserIndicators } from '../../../core/models/models';
import { DashboardApi } from '../../../core/api';
import { ToastService } from '../../../core/services/toast.service';
import { CHART_COLORS, ChartItem } from '../../../shared/components/charts/chart.models';
import { isoDate } from '../../../shared/utils/dates';
import { UserStatus } from '../../../core/constants/statuses';
import { loadable } from '../../../shared/state/loadable';
import { KpiComponent } from '../../../shared/components/kpi/kpi.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { ColumnChartComponent } from '../../../shared/components/column-chart/column-chart.component';
import { HBarChartComponent } from '../../../shared/components/hbar-chart/hbar-chart.component';
import { DonutChartComponent } from '../../../shared/components/donut-chart/donut-chart.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { TitleCasePipe, CurrencyPipe, DatePipe } from '@angular/common';
import { MAX_CASHIERS_PER_CASH } from '../../../core/constants/limits';

const STATUS_COLORS: Record<string, string> = { [UserStatus.Active]: '#16A34A', [UserStatus.Pending]: '#D97706', [UserStatus.Blocked]: '#DC2626', [UserStatus.Inactive]: '#94A3B8' };

type CashierMetric = 'turns' | 'amount' | 'contracts';

type ManagerMetric = 'assigned' | 'attended' | 'users';

type DetailTab = 'cashes' | 'cashiers' | 'managers' | 'sessions';

@Component({
  selector: 'app-dashboard',
  templateUrl: './dashboard.component.html',
  imports: [
    ReactiveFormsModule,
    KpiComponent,
    LoadStateComponent,
    ColumnChartComponent,
    HBarChartComponent,
    DonutChartComponent,
    StatusBadgeComponent,
    TitleCasePipe,
    CurrencyPipe,
    DatePipe,
  ],
})
export class DashboardComponent implements OnInit {
  private api = inject(DashboardApi);
  private fb = inject(FormBuilder);
  private toast = inject(ToastService);
  readonly maxCashiers = MAX_CASHIERS_PER_CASH;

  readonly usersState = loadable<UserIndicators | null>(null);
  readonly users = this.usersState.value;
  readonly opsState = loadable<OperationIndicators | null>(null);
  readonly ops = this.opsState.value;
  /** Actividad diaria indexada por fecha (yyyy-MM-dd). */
  private readonly daily = computed(() => new Map((this.ops()?.daily ?? []).map(d => [d.date, d])));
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

  readonly turnsByDay = computed<ChartItem[]>(() =>
    this.days().map(d => ({ label: d.slice(8, 10) + '/' + d.slice(5, 7), value: this.daily().get(d)?.turns ?? 0 })));

  readonly amountByDay = computed<ChartItem[]>(() =>
    this.days().map(d => ({ label: d.slice(8, 10) + '/' + d.slice(5, 7), value: Math.round((this.daily().get(d)?.paymentsAmount ?? 0) * 100) / 100 })));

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

  loadUsers(): void { this.usersState.load(this.api.users()); }

  loadOperations(): void {
    const { from, to } = this.filter.getRawValue();
    if (from && to && from > to) { this.toast.warning('La fecha inicial no puede ser mayor a la final.'); return; }
    // Incluye la evolución diaria, agregada en el servidor.
    this.opsState.load(this.api.operations(from || null, to || null));
  }
}
