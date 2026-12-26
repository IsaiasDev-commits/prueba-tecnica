import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { loadable } from '../../../shared/state/loadable';
import { submission } from '../../../shared/state/submission';
import { FormBuilder, Validators, ReactiveFormsModule, FormsModule } from '@angular/forms';
import { Cash, CatalogItem, Turn } from '../../../core/models/models';
import { CashesApi, CatalogsApi, TurnsApi } from '../../../core/api';
import { ToastService } from '../../../core/services/toast.service';
import { ConfirmService } from '../../../shared/services/confirm.service';
import { today } from '../../../shared/utils/dates';
import { TurnStatus } from '../../../core/constants/statuses';
import { serverPage } from '../../../shared/state/server-page';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { PaginatorComponent } from '../../../shared/components/paginator/paginator.component';
import { DatePipe } from '@angular/common';

@Component({
  selector: 'app-manager-turns',
  templateUrl: './manager-turns.component.html',
  imports: [
    ReactiveFormsModule,
    FieldErrorComponent,
    LoadStateComponent,
    StatusBadgeComponent,
    FormsModule,
    EmptyStateComponent,
    PaginatorComponent,
    DatePipe,
    IconComponent,
  ],
})
export class ManagerTurnsComponent implements OnInit {
  protected readonly TurnStatus = TurnStatus;
  private turnsApi = inject(TurnsApi);
  private cashesApi = inject(CashesApi);
  private catalogs = inject(CatalogsApi);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  /** Guarda de envío: una operación a la vez; los errores los notifica el interceptor. */
  readonly submitting = submission();
  private fb = inject(FormBuilder);

  readonly cashesState = loadable<Cash[]>([]);
  readonly cashes = this.cashesState.value;
  readonly activeCashes = computed(() => this.cashes().filter(c => c.active && c.users.length > 0));
  readonly typesState = loadable<CatalogItem[]>([]);
  readonly types = this.typesState.value;
  readonly statusesState = loadable<CatalogItem[]>([]);
  readonly statuses = this.statusesState.value;
  readonly catalogsFailed = computed(() => this.cashesState.failed() || this.typesState.failed() || this.statusesState.failed());
  readonly last = signal<Turn | null>(null);

  form = this.fb.group({
    cashId: [null as number | null, Validators.required],
    attentionTypeId: [null as string | null, Validators.required],
  });
  filter = this.fb.group({ date: [today()], cashId: [null as number | null], statusId: [null as string | null], onlyMine: [false] });
  /** Turnos paginados en el servidor con los filtros del formulario. */
  readonly turnsPage = serverPage<Turn>((page, size) => {
    const f = this.filter.getRawValue();
    return this.turnsApi.list({ date: f.date, cashId: f.cashId, statusId: f.statusId, onlyMine: !!f.onlyMine }, page, size);
  });
  readonly turnsState = this.turnsPage.state;

  ngOnInit(): void {
    this.loadCatalogs();
    this.load();
  }

  /** Cajas, tipos de atención y estados para los selectores; si fallan, la pantalla ofrece reintentar. */
  loadCatalogs(): void {
    this.cashesState.load(this.cashesApi.list());
    this.typesState.load(this.catalogs.attentionTypes());
    this.statusesState.load(this.catalogs.attentionStatuses());
  }

  load(): void { this.turnsPage.load(); }

  /** Filtro nuevo: vuelve a la primera página. */
  search(): void { this.turnsPage.reset(); }

  create(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const { cashId, attentionTypeId } = this.form.getRawValue();
    this.submitting.run(this.turnsApi.create(cashId!, attentionTypeId!), t => {
      this.last.set(t);
      this.toast.success(`Turno ${t.description} asignado a ${t.cashDescription}.`);
      this.load();
    });
  }

  reassign(t: Turn, cashId: number): void {
    if (cashId === t.cashId) return;
    this.submitting.run(this.turnsApi.update(t.turnId, cashId),
      () => { this.toast.success('Turno reasignado.'); this.load(); },
      () => this.load());
  }

  async remove(t: Turn): Promise<void> {
    if (!(await this.confirm.ask({ title: 'Eliminar turno', message: `El turno ${t.description} se eliminará de la cola de ${t.cashDescription}.`, confirmText: 'Eliminar', tone: 'danger' }))) return;
    this.submitting.run(this.turnsApi.delete(t.turnId), () => { this.toast.success('Turno eliminado.'); this.load(); });
  }
}
