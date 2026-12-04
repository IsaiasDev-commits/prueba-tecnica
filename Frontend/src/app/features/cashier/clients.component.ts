import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { Client, ClientRequest, Contract, Payment } from '../../core/models/models';
import { ClientsApi, ContractsApi, PaymentsApi } from '../../core/services/api.services';
import { ToastService } from '../../core/services/core.services';
import { applyServerErrors, pageOf } from '../../shared/components/shared-components';
import { ConfirmService } from '../../shared/components/ui-components';
import { ClientFormComponent } from './client-form.component';

/** Mantenimiento de clientes (solo cajero): ficha, edición, estado, eliminación lógica y carga masiva. */
@Component({
  selector: 'app-clients',
  standalone: false,
  template: `
    <header class="page-header">
      <div>
        <div class="eyebrow">Caja</div>
        <h1 class="page-title">Clientes</h1>
        <p class="page-subtitle">Mantenimiento de clientes: datos personales, estado, contratos asociados y carga masiva.</p>
      </div>
      <div class="page-actions"><button class="btn btn-primary" (click)="openForm(null)">Nuevo cliente</button></div>
    </header>
    <section class="panel">
      <form class="toolbar" [formGroup]="filter" (ngSubmit)="page.set(1); load()" role="search">
        <div class="toolbar-grow">
          <label class="form-label" for="c-search">Buscar</label>
          <div class="search-input">
            <app-icon name="search" [size]="15" />
            <input id="c-search" class="form-control form-control-sm" formControlName="search" placeholder="Identificación, nombres, apellidos o correo" />
          </div>
        </div>
        <div>
          <label class="form-label" for="c-active">Estado</label>
          <select id="c-active" class="form-select form-select-sm" formControlName="active">
            <option [ngValue]="null">Todos</option><option [ngValue]="true">Activos</option><option [ngValue]="false">Inactivos</option>
          </select>
        </div>
        <button class="btn btn-sm btn-outline-primary" type="submit">Buscar</button>
        <span class="ms-auto small text-muted-2 align-self-center">{{ clients().length }} registros</span>
      </form>
      @if (!loaded()) { <app-skeleton [rows]="8" /> } @else {
        <div class="table-responsive">
          <table class="table table-hover data-table table-stack">
            <thead><tr><th>Cliente</th><th>Identificación</th><th>Contacto</th><th>Dirección</th><th>Estado</th><th class="col-actions">Acciones</th></tr></thead>
            <tbody>
              @for (c of pagedClients(); track c.clientId) {
                <tr>
                  <td data-label="Cliente"><span class="fw-semibold">{{ c.name }} {{ c.lastName }}</span><span class="cell-sub">Desde {{ c.creationDate | date: 'mediumDate' }}</span></td>
                  <td data-label="Identificación" class="text-mono">{{ c.identification }}</td>
                  <td data-label="Contacto">{{ c.email }}<span class="cell-sub">{{ c.phoneNumber }}</span></td>
                  <td data-label="Dirección">{{ c.address }}<span class="cell-sub">{{ c.referenceAddress }}</span></td>
                  <td data-label="Estado">
                    <div class="form-check form-switch mb-0">
                      <input class="form-check-input" type="checkbox" role="switch" [checked]="c.active" (change)="toggle(c)" [id]="'act' + c.clientId" />
                      <label class="form-check-label small" [for]="'act' + c.clientId">{{ c.active ? 'Activo' : 'Inactivo' }}</label>
                    </div>
                  </td>
                  <td class="col-actions">
                    <div class="table-actions">
                      <button class="btn btn-sm btn-ghost-primary" (click)="view(c)">Ver</button>
                      <button class="btn btn-sm btn-ghost-primary" (click)="openForm(c)">Editar</button>
                      <button class="btn btn-sm btn-ghost-danger" (click)="remove(c)">Eliminar</button>
                    </div>
                  </td>
                </tr>
              } @empty { <tr class="empty-row"><td colspan="6"><app-empty-state title="Sin resultados" message="No hay clientes que coincidan con la búsqueda." /></td></tr> }
            </tbody>
          </table>
        </div>
        <app-paginator [total]="clients().length" [page]="page()" [pageSize]="pageSize" (pageChange)="page.set($event)" />
      }
    </section>
    <app-bulk-upload title="Carga masiva de clientes"
      [columns]="['name', 'lastname', 'identification', 'email', 'phonenumber', 'address', 'referenceaddress']"
      [sample]="['Juan', 'Perez', '0912345678', 'juan@correo.com', '0991234567', 'Av. Principal 123 y Secundaria', 'Frente al parque central']"
      [uploader]="bulkUpload" (uploaded)="load()" />

    <app-modal [open]="open()" [title]="editing() ? 'Editar cliente' : 'Nuevo cliente'" size="lg" (closed)="open.set(false)">
      <app-client-form [client]="editing()" [busy]="busy()" (saved)="save($event)" (cancelled)="open.set(false)" />
    </app-modal>

    <app-modal [open]="!!viewing()" title="Ficha del cliente" size="lg" (closed)="viewing.set(null)">
      @if (viewing(); as c) {
        <div class="client-head">
          <span class="avatar" aria-hidden="true">{{ c.name.charAt(0) + c.lastName.charAt(0) }}</span>
          <div><div class="nm">{{ c.name }} {{ c.lastName }}</div>
            <div class="d-flex gap-2 align-items-center small"><span class="text-mono text-muted-2">{{ c.identification }}</span>
              <app-status-badge [status]="c.active ? 'ACT' : 'INA'" [label]="c.active ? 'Activo' : 'Inactivo'" /></div></div>
        </div>
        <div class="client-grid mb-4">
          <div class="f"><div class="l">Correo</div><div class="v">{{ c.email }}</div></div>
          <div class="f"><div class="l">Teléfono</div><div class="v text-mono">{{ c.phoneNumber }}</div></div>
          <div class="f"><div class="l">Cliente desde</div><div class="v">{{ c.creationDate | date: 'mediumDate' }}</div></div>
          <div class="f" style="grid-column: span 2"><div class="l">Dirección</div><div class="v">{{ c.address }}</div></div>
          <div class="f"><div class="l">Referencia</div><div class="v">{{ c.referenceAddress }}</div></div>
        </div>
        <h3 class="form-section-title">Contratos</h3>
        @if (detailLoading()) { <app-skeleton [rows]="3" /> } @else {
          <div class="table-responsive mb-4 border rounded">
            <table class="table table-sm data-table table-stack">
              <thead><tr><th>N.º</th><th>Servicio</th><th class="text-end">Precio</th><th>Forma de pago</th><th>Vigencia</th><th>Estado</th></tr></thead>
              <tbody>
                @for (k of viewContracts(); track k.contractId) {
                  <tr><td data-label="N.º" class="text-mono">{{ k.contractId }}</td><td data-label="Servicio">{{ k.serviceName }}<span class="cell-sub">{{ k.speedMbps }} Mbps</span></td>
                    <td data-label="Precio" class="text-end money">{{ k.price | currency: 'USD' }}</td><td data-label="Forma de pago">{{ k.methodPaymentDescription }}</td>
                    <td data-label="Vigencia" class="col-date">{{ k.startDate | date: 'dd/MM/yyyy' }} – {{ k.endDate | date: 'dd/MM/yyyy' }}</td>
                    <td data-label="Estado"><app-status-badge [status]="k.statusId" [label]="k.statusDescription" /></td></tr>
                } @empty { <tr class="empty-row"><td colspan="6">El cliente no tiene contratos.</td></tr> }
              </tbody>
            </table>
          </div>
          <h3 class="form-section-title">Pagos registrados <span class="text-lowercase fw-normal">(total {{ paidTotal() | currency: 'USD' }})</span></h3>
          <div class="table-responsive border rounded">
            <table class="table table-sm data-table table-stack">
              <thead><tr><th>Fecha</th><th>Contrato</th><th>Forma de pago</th><th>Referencia</th><th class="text-end">Monto</th></tr></thead>
              <tbody>
                @for (p of viewPayments(); track p.paymentId) {
                  <tr><td data-label="Fecha" class="col-date">{{ p.paymentDate | date: 'short' }}</td><td data-label="Contrato" class="text-mono">{{ p.contractId }}</td>
                    <td data-label="Forma de pago">{{ p.methodPaymentDescription }}</td><td data-label="Referencia">{{ p.reference ?? '—' }}</td>
                    <td data-label="Monto" class="text-end money">{{ p.amount | currency: 'USD' }}</td></tr>
                } @empty { <tr class="empty-row"><td colspan="5">Sin pagos registrados.</td></tr> }
              </tbody>
            </table>
          </div>
        }
      }
    </app-modal>`,
})
export class ClientsComponent implements OnInit {
  private api = inject(ClientsApi);
  private contractsApi = inject(ContractsApi);
  private paymentsApi = inject(PaymentsApi);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  private fb = inject(FormBuilder);
  @ViewChild(ClientFormComponent) clientForm?: ClientFormComponent;

  readonly clients = signal<Client[]>([]);
  readonly loaded = signal(false);
  readonly page = signal(1);
  readonly pageSize = 20;
  readonly pagedClients = computed(() => pageOf(this.clients(), this.page(), this.pageSize));
  readonly open = signal(false);
  readonly editing = signal<Client | null>(null);
  readonly busy = signal(false);
  readonly viewing = signal<Client | null>(null);
  readonly viewContracts = signal<Contract[]>([]);
  readonly viewPayments = signal<Payment[]>([]);
  readonly detailLoading = signal(false);
  readonly paidTotal = computed(() => this.viewPayments().reduce((s, p) => s + p.amount, 0));
  filter = this.fb.group({ search: [''], active: [null as boolean | null] });
  bulkUpload = (file: File) => this.api.bulk(file);

  ngOnInit(): void { this.load(); }

  load(): void {
    const f = this.filter.getRawValue();
    this.api.list(f.search, f.active).subscribe(c => {
      this.clients.set(c);
      this.loaded.set(true);
      this.page.set(Math.min(this.page(), Math.max(1, Math.ceil(c.length / this.pageSize))));
    });
  }

  openForm(c: Client | null): void { this.editing.set(c); this.open.set(true); }

  /** Ficha del cliente con sus contratos y pagos (consultas existentes de la API). */
  view(c: Client): void {
    this.viewing.set(c);
    this.detailLoading.set(true);
    forkJoin({ contracts: this.contractsApi.list(c.clientId), payments: this.paymentsApi.list(c.clientId) }).subscribe({
      next: r => { this.viewContracts.set(r.contracts); this.viewPayments.set(r.payments); this.detailLoading.set(false); },
      error: () => this.detailLoading.set(false),
    });
  }

  save(body: ClientRequest): void {
    this.busy.set(true);
    const c = this.editing();
    (c ? this.api.update(c.clientId, body) : this.api.create(body)).subscribe({
      next: () => {
        this.busy.set(false);
        this.open.set(false);
        this.toast.success(c ? 'Cliente actualizado.' : 'Cliente registrado.');
        this.load();
      },
      error: (e: HttpErrorResponse) => {
        this.busy.set(false);
        if (this.clientForm) applyServerErrors(this.clientForm.form, e);
      },
    });
  }

  toggle(c: Client): void {
    this.api.changeStatus(c.clientId, !c.active).subscribe({
      next: () => { this.toast.success(`Cliente ${!c.active ? 'activado' : 'inactivado'}.`); this.load(); },
      error: () => this.load(),
    });
  }

  async remove(c: Client): Promise<void> {
    const ok = await this.confirm.ask({
      title: 'Eliminar cliente', message: `Se eliminará lógicamente a ${c.name} ${c.lastName}. No es posible si tiene contratos vigentes.`,
      confirmText: 'Eliminar', tone: 'danger',
    });
    if (!ok) return;
    this.api.delete(c.clientId).subscribe(() => { this.toast.success('Cliente eliminado.'); this.load(); });
  }
}
