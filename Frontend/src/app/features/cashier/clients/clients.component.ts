import { submission } from '../../../shared/state/submission';
import { Component, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { Client, ClientRequest, Contract, PagedResult, Payment } from '../../../core/models/models';
import { ClientsApi, ContractsApi, PaymentsApi } from '../../../core/api';
import { ToastService } from '../../../core/services/toast.service';
import { applyServerErrors } from '../../../shared/utils/form-errors';
import { serverPage } from '../../../shared/state/server-page';
import { ConfirmService } from '../../../shared/services/confirm.service';
import { ClientFormComponent } from '../client-form/client-form.component';
import { loadable } from '../../../shared/state/loadable';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { PaginatorComponent } from '../../../shared/components/paginator/paginator.component';
import { BulkUploadComponent } from '../../../shared/components/bulk-upload/bulk-upload.component';
import { ModalComponent } from '../../../shared/components/modal/modal.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { ClientHistoryComponent } from '../client-history/client-history.component';
import { receiptFileName, saveBlob } from '../../../shared/utils/download';

interface ClientDetail { contracts: PagedResult<Contract>; payments: PagedResult<Payment> }
const NONE = { items: [], page: 1, pageSize: 100, totalCount: 0 };
const EMPTY_DETAIL: ClientDetail = { contracts: NONE, payments: NONE };
/** La ficha muestra hasta 100 contratos y los 100 pagos más recientes (máximo por página de la API). */
const DETAIL_SIZE = 100;

/** Mantenimiento de clientes (solo cajero): ficha, edición, estado, eliminación lógica y carga masiva. */
@Component({
  selector: 'app-clients',
  templateUrl: './clients.component.html',
  imports: [
    ReactiveFormsModule,
    IconComponent,
    LoadStateComponent,
    EmptyStateComponent,
    PaginatorComponent,
    BulkUploadComponent,
    ModalComponent,
    ClientFormComponent,
    StatusBadgeComponent,
    CurrencyPipe,
    DatePipe,
    ClientHistoryComponent,
  ],
})
export class ClientsComponent implements OnInit {
  private api = inject(ClientsApi);
  private contractsApi = inject(ContractsApi);
  private paymentsApi = inject(PaymentsApi);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  /** Guarda de envío: una operación a la vez; los errores los notifica el interceptor. */
  readonly submitting = submission();
  /** Descarga de comprobantes: no bloquea las demás acciones. */
  readonly downloading = submission();
  private fb = inject(FormBuilder);
  @ViewChild(ClientFormComponent) clientForm?: ClientFormComponent;

  /** Listado paginado en el servidor con los filtros del formulario. */
  readonly clientsPage = serverPage<Client>((page, size) => {
    const f = this.filter.getRawValue();
    return this.api.list(f.search, f.active, page, size);
  });
  readonly clientsState = this.clientsPage.state;
  readonly open = signal(false);
  readonly editing = signal<Client | null>(null);
  readonly viewing = signal<Client | null>(null);
  readonly detail = loadable<ClientDetail>(EMPTY_DETAIL);
  readonly viewContracts = computed(() => this.detail.value().contracts.items);
  readonly viewPayments = computed(() => this.detail.value().payments.items);
  readonly paymentsCount = computed(() => this.detail.value().payments.totalCount);
  /** Hay más pagos que los mostrados: el total corresponde solo a los más recientes. */
  readonly paymentsTruncated = computed(() => this.paymentsCount() > this.viewPayments().length);
  readonly paidTotal = computed(() => this.viewPayments().reduce((s, p) => s + p.amount, 0));
  filter = this.fb.group({ search: [''], active: [null as boolean | null] });
  bulkUpload = (file: File) => this.api.bulk(file);

  ngOnInit(): void { this.load(); }

  load(): void { this.clientsPage.load(); }

  /** Filtro nuevo: vuelve a la primera página. */
  search(): void { this.clientsPage.reset(); }

  openForm(c: Client | null): void { this.editing.set(c); this.open.set(true); }

  /** Ficha del cliente con sus contratos y pagos (consultas existentes de la API). */
  view(c: Client): void {
    this.viewing.set(c);
    this.detail.reset(EMPTY_DETAIL);
    this.detail.load(forkJoin({
      contracts: this.contractsApi.list(c.clientId, null, 1, DETAIL_SIZE),
      payments: this.paymentsApi.list(c.clientId, null, 1, DETAIL_SIZE),
    }));
  }

  downloadReceipt(p: Payment): void {
    this.downloading.run(this.paymentsApi.receipt(p.paymentId), blob => saveBlob(blob, receiptFileName(p.paymentId)));
  }

  save(body: ClientRequest): void {
    const c = this.editing();
    this.submitting.run(c ? this.api.update(c.clientId, body) : this.api.create(body), () => {
      this.open.set(false);
      this.toast.success(c ? 'Cliente actualizado.' : 'Cliente registrado.');
      this.load();
    }, e => { if (this.clientForm) applyServerErrors(this.clientForm.form, e); });
  }

  toggle(c: Client): void {
    this.submitting.run(this.api.changeStatus(c.clientId, !c.active),
      () => { this.toast.success(`Cliente ${!c.active ? 'activado' : 'inactivado'}.`); this.load(); },
      () => this.load());
  }

  async remove(c: Client): Promise<void> {
    const ok = await this.confirm.ask({
      title: 'Eliminar cliente', message: `Se eliminará lógicamente a ${c.name} ${c.lastName}. No es posible si tiene contratos vigentes.`,
      confirmText: 'Eliminar', tone: 'danger',
    });
    if (!ok) return;
    this.submitting.run(this.api.delete(c.clientId), () => { this.toast.success('Cliente eliminado.'); this.load(); });
  }
}
