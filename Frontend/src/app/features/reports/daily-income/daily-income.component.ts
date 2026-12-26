import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ReportsApi } from '../../../core/api';
import { DailyIncome } from '../../../core/models/models';
import { KpiComponent } from '../../../shared/components/kpi/kpi.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { loadable } from '../../../shared/state/loadable';
import { today } from '../../../shared/utils/dates';

/** Resumen de ingresos de un día por caja, cajero y forma de pago (el cierre del día del supervisor). */
@Component({
  selector: 'app-daily-income',
  templateUrl: './daily-income.component.html',
  imports: [ReactiveFormsModule, KpiComponent, LoadStateComponent, CurrencyPipe, DatePipe],
})
export class DailyIncomeComponent implements OnInit {
  private readonly api = inject(ReportsApi);
  readonly date = new FormControl(today(), { nonNullable: true });
  readonly report = loadable<DailyIncome | null>(null);

  ngOnInit(): void { this.load(); }

  load(): void { this.report.load(this.api.dailyIncome(this.date.value || null)); }

  /** Proporción de un importe sobre el total del día, para la barra de cada fila. */
  share(amount: number): number {
    const total = this.report.value()?.total ?? 0;
    return total > 0 ? Math.round((amount / total) * 100) : 0;
  }
}
