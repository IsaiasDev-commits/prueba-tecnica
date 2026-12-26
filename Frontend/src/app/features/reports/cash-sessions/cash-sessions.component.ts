import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { CashSessionsApi, CashesApi } from '../../../core/api';
import { Cash, CashSessionStatus, CashSessionSummary } from '../../../core/models/models';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { ModalComponent } from '../../../shared/components/modal/modal.component';
import { MethodTotalsTableComponent } from '../../../shared/components/method-totals-table/method-totals-table.component';
import { PaginatorComponent } from '../../../shared/components/paginator/paginator.component';
import { loadable } from '../../../shared/state/loadable';
import { serverPage } from '../../../shared/state/server-page';
import { CASH_COUNT_STATUS, differenceKind } from '../../../shared/utils/cash-count';
import { isoDate, today } from '../../../shared/utils/dates';

/** Primer día del rango por defecto: últimos 7 días. */
const weekAgo = (): string => isoDate(new Date(Date.now() - 6 * 86_400_000));

/**
 * Historial de sesiones de caja con su arqueo (supervisión): quién abrió cada caja, con qué fondo, cuánto efectivo
 * debía haber al cerrar, cuánto declaró el cajero y por qué no cuadró.
 */
@Component({
  selector: 'app-cash-sessions',
  templateUrl: './cash-sessions.component.html',
  imports: [ReactiveFormsModule, LoadStateComponent, EmptyStateComponent, PaginatorComponent, ModalComponent, MethodTotalsTableComponent, CurrencyPipe, DatePipe],
})
export class CashSessionsComponent implements OnInit {
  private readonly api = inject(CashSessionsApi);
  private readonly cashesApi = inject(CashesApi);
  private readonly fb = inject(FormBuilder);

  readonly statuses = CASH_COUNT_STATUS;
  readonly statusKeys = Object.keys(CASH_COUNT_STATUS) as CashSessionStatus[];
  readonly differenceKind = differenceKind;
  readonly filter = this.fb.group({
    from: [weekAgo()], to: [today()], cashId: [null as number | null], status: [null as CashSessionStatus | null],
  });
  readonly cashes = loadable<Cash[]>([]);
  readonly sessions = serverPage<CashSessionSummary>((page, size) => this.api.list(this.filter.getRawValue(), page, size));
  readonly viewing = signal<CashSessionSummary | null>(null);

  ngOnInit(): void {
    this.cashes.load(this.cashesApi.list());
    this.sessions.load();
  }

  search(): void { this.sessions.reset(); }
}
