import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnDestroy, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { Subscription, interval } from 'rxjs';
import {
  Attention, Cash, CashSession, Client, ClientRequest, Contract, InternetService, MethodPayment, Turn,
} from '../../core/models/models';
import {
  AttentionsApi, CashesApi, CatalogsApi, ClientsApi, ContractsApi, PaymentsApi, ServicesApi, TurnsApi,
} from '../../core/services/api.services';
import { AuthService, ToastService } from '../../core/services/core.services';
import { applyServerErrors } from '../../shared/components/shared-components';
import { ConfirmService } from '../../shared/components/ui-components';
import { AppValidators } from '../../shared/validators/app-validators';
import { ClientFormComponent } from './client-form.component';

type Process = 'hire' | 'payment' | 'service' | 'method' | 'cancel' | 'attention';

/**
 * Procesos de caja del cajero:
 * 1) abrir la caja en exclusiva, 2) llamar turnos, 3) buscar o registrar al cliente por identificación,
 * 4) contratar, pagar, cambiar servicio, cambiar forma de pago o cancelar, 5) finalizar el turno.
 */
@Component({
  selector: 'app-cash-process',
  standalone: false,
  template: `
    <header class="page-header mb-3">
      <div>
        <div class="eyebrow">Caja</div>
        <h1 class="page-title">Procesos de caja</h1>
        @if (!session()) { <p class="page-subtitle">Abra una de sus cajas asignadas para comenzar a atender turnos.</p> }
      </div>
    </header>

    <!-- 1. Apertura de caja -->
    @if (!session()) {
      <section class="panel">
        <div class="panel-header">
          <h2 class="panel-title">Seleccione la caja a operar</h2>
          <span class="panel-meta">Una caja solo puede ser operada por un cajero a la vez.</span>
        </div>
        <table class="table data-table table-stack">
          <thead><tr><th>Caja</th><th>Estado</th><th>Disponibilidad</th><th class="col-actions">Acción</th></tr></thead>
          <tbody>
            @for (c of myCashes(); track c.cashId) {
              <tr>
                <td data-label="Caja" class="fw-semibold">{{ c.cashDescription }}</td>
                <td data-label="Estado"><app-status-badge [status]="c.active ? 'ACT' : 'INA'" [label]="c.active ? 'Activa' : 'Inactiva'" /></td>
                <td data-label="Disponibilidad">
                  @if (c.sessionUsername) { <span class="status status-warning">Operada por {{ c.sessionUsername }}</span> }
                  @else { <span class="status status-success">Disponible</span> }
                </td>
                <td class="col-actions"><button class="btn btn-sm btn-primary" [disabled]="!c.active" (click)="openCash(c)">Abrir caja</button></td>
              </tr>
            } @empty {
              <tr class="empty-row"><td colspan="4"><app-empty-state title="Sin cajas asignadas" message="Solicite a su gestor que lo asigne a una caja." /></td></tr>
            }
          </tbody>
        </table>
      </section>
    } @else {
      <div class="cash-bar" role="region" aria-label="Caja en operación">
        <div class="cash-id">
          <span class="live">En operación</span>
          <span class="cash-name">{{ session()!.cashDescription }}</span>
        </div>
        <div class="facts">
          <span>Operador: <b>{{ me() }}</b></span>
          <span>Apertura: <b>{{ session()!.startDate | date: 'shortTime' }}</b></span>
          <span>En cola: <b>{{ pendingCount() }}</b></span>
        </div>
        <div class="d-flex gap-2">
          <button class="btn btn-sm btn-outline-light" (click)="loadQueue()">Actualizar cola</button>
          <button class="btn btn-sm btn-light" (click)="closeCash()">Cerrar caja</button>
        </div>
      </div>

      <div class="cash-workspace">
        <!-- 2. Cola de turnos -->
        <section class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Cola del día</h2>
            <span class="count-badge">{{ queue().length }}</span>
          </div>
          <ul class="list-unstyled mb-0" aria-label="Turnos en cola">
            @for (t of queue(); track t.turnId; let i = $index) {
              <li class="queue-item" [class.is-current]="t.statusId === 'EAT'">
                <div class="d-flex align-items-center gap-2 min-w-0">
                  <span class="pos">{{ i + 1 }}</span>
                  <div class="min-w-0"><div class="code">{{ t.description }}</div><div class="type text-truncate">{{ t.attentionTypeDescription }}</div></div>
                </div>
                @if (t.statusId === 'PEN') {
                  <button class="btn btn-sm btn-outline-primary" [disabled]="!!current()" (click)="call(t)">Llamar</button>
                } @else {
                  <app-status-badge [status]="t.statusId" [label]="t.cashierUsername === me() ? 'Atendiendo' : t.statusDescription" />
                }
              </li>
            } @empty { <li><app-empty-state icon="queue" title="Cola vacía" message="No hay turnos pendientes para esta caja." /></li> }
          </ul>
        </section>

        <!-- 3. Atención del turno -->
        <div class="ws-col">
          @if (current(); as t) {
            <section class="panel">
              <div class="turn-hero">
                <div class="d-flex align-items-center gap-3">
                  <div>
                    <div class="turn-label">Turno en atención</div>
                    <div class="turn-code">{{ t.description }}</div>
                  </div>
                  <div class="turn-meta">
                    <div class="fw-semibold">{{ t.attentionTypeDescription }}</div>
                    <div class="text-muted-2">Llamado a las {{ t.calledAt | date: 'shortTime' }}</div>
                  </div>
                </div>
                <div class="d-flex flex-wrap gap-2">
                  <button class="btn btn-outline-secondary" (click)="cancelTurn(t)">No se presentó</button>
                  <button class="btn btn-teal" (click)="finishTurn(t)">Finalizar turno</button>
                </div>
              </div>
            </section>

            <!-- Cliente -->
            <section class="panel">
              <div class="panel-header">
                <h2 class="panel-title">Cliente</h2>
                @if (client()) { <button class="btn btn-sm btn-ghost-primary" (click)="clearClient()">Cambiar cliente</button> }
              </div>
              <div class="panel-body">
                @if (!client()) {
                  <form class="d-flex flex-wrap gap-2 align-items-start" [formGroup]="searchForm" (ngSubmit)="searchClient()" novalidate role="search">
                    <div style="flex: 1 1 260px; max-width: 360px">
                      <label class="visually-hidden" for="search-ident">Identificación del cliente</label>
                      <div class="search-input">
                        <app-icon name="search" [size]="15" />
                        <input id="search-ident" class="form-control text-mono" formControlName="identification" maxlength="13" inputmode="numeric"
                               placeholder="Cédula o RUC del cliente" autocomplete="off"
                               [class.is-invalid]="searchForm.controls.identification.invalid && searchForm.controls.identification.touched" />
                      </div>
                      <app-field-error [control]="searchForm.controls.identification" />
                    </div>
                    <button class="btn btn-primary" type="submit">Buscar</button>
                  </form>
                  @if (notFound()) {
                    <div class="note mt-3 mb-3" role="status"><app-icon name="info" [size]="15" /><span>El cliente no está registrado. Complete sus datos para registrarlo.</span></div>
                    <app-client-form [client]="null" [identification]="searchForm.controls.identification.value" [busy]="busy()"
                      (saved)="registerClient($event)" (cancelled)="notFound.set(false)" />
                  }
                } @else {
                  <div class="client-head">
                    <span class="avatar" aria-hidden="true">{{ clientInitials() }}</span>
                    <div class="min-w-0">
                      <div class="nm">{{ client()!.name }} {{ client()!.lastName }}</div>
                      <div class="d-flex align-items-center gap-2 small">
                        <span class="text-mono text-muted-2">{{ client()!.identification }}</span>
                        <app-status-badge [status]="client()!.active ? 'ACT' : 'INA'" [label]="client()!.active ? 'Activo' : 'Inactivo'" />
                      </div>
                    </div>
                  </div>
                  <div class="client-grid">
                    <div class="f"><div class="l">Correo</div><div class="v">{{ client()!.email }}</div></div>
                    <div class="f"><div class="l">Teléfono</div><div class="v text-mono">{{ client()!.phoneNumber }}</div></div>
                    <div class="f"><div class="l">Contratos vigentes</div><div class="v fw-semibold">{{ activeContracts().length }}</div></div>
                    <div class="f" style="grid-column: span 2"><div class="l">Dirección</div><div class="v">{{ client()!.address }}</div></div>
                    <div class="f"><div class="l">Referencia</div><div class="v">{{ client()!.referenceAddress }}</div></div>
                  </div>
                }
              </div>
            </section>

            <!-- 4. Operaciones -->
            @if (client()) {
              <section class="panel">
                <div class="op-tabs" role="tablist" aria-label="Operaciones de caja">
                  @for (p of processes; track p.key) {
                    <button class="op-tab" type="button" role="tab" [class.active]="process() === p.key" [attr.aria-selected]="process() === p.key"
                            (click)="process.set(p.key)">{{ p.label }}</button>
                  }
                </div>
                <div class="panel-body" role="tabpanel">
                  @switch (process()) {
                    @case ('hire') {
                      <form class="row g-3" [formGroup]="hireForm" (ngSubmit)="hire()" novalidate>
                        <div class="col-md-6"><label class="form-label" for="op-service">Servicio<span class="req">*</span></label>
                          <select id="op-service" class="form-select" formControlName="serviceId"><option [ngValue]="null">Seleccione…</option>
                            @for (s of services(); track s.serviceId) { <option [ngValue]="s.serviceId">{{ s.serviceName }} · {{ s.speedMbps }} Mbps · {{ s.price | currency: 'USD' }}</option> }</select>
                          <app-field-error [control]="hireForm.controls.serviceId" /></div>
                        <div class="col-md-4"><label class="form-label" for="op-method">Forma de pago<span class="req">*</span></label>
                          <select id="op-method" class="form-select" formControlName="methodPaymentId"><option [ngValue]="null">Seleccione…</option>
                            @for (m of methods(); track m.methodPaymentId) { <option [ngValue]="m.methodPaymentId">{{ m.description }}</option> }</select>
                          <app-field-error [control]="hireForm.controls.methodPaymentId" /></div>
                        <div class="col-md-2"><label class="form-label" for="op-months">Plazo (meses)<span class="req">*</span></label>
                          <input id="op-months" type="number" class="form-control" formControlName="termMonths" min="1" max="60" />
                          <app-field-error [control]="hireForm.controls.termMonths" /></div>
                        @if (selectedService(); as s) {
                          <div class="col-12">
                            <div class="op-summary">
                              <div><div class="l">Plan seleccionado</div><div class="fw-semibold">{{ s.serviceName }} · <span class="speed-pill">{{ s.speedMbps }}<span class="u">Mbps</span></span></div>
                                <div class="small text-muted-2">Equipos: {{ deviceNames(s) || 'ninguno' }}</div></div>
                              <div class="text-end"><div class="l">Precio mensual</div><div class="money money-lg">{{ s.price | currency: 'USD' }}</div></div>
                            </div>
                          </div>
                        }
                        <div class="col-12 text-end"><button class="btn btn-primary" type="submit">Contratar servicio</button></div>
                      </form>
                    }
                    @case ('payment') {
                      <form class="row g-3" [formGroup]="paymentForm" (ngSubmit)="pay()" novalidate>
                        <div class="col-md-5"><label class="form-label" for="op-pay-contract">Contrato<span class="req">*</span></label>
                          <select id="op-pay-contract" class="form-select" formControlName="contractId" (change)="suggestAmount()"><option [ngValue]="null">Seleccione…</option>
                            @for (k of activeContracts(); track k.contractId) { <option [ngValue]="k.contractId">N.º {{ k.contractId }} · {{ k.serviceName }}</option> }</select>
                          <app-field-error [control]="paymentForm.controls.contractId" /></div>
                        <div class="col-md-3"><label class="form-label" for="op-amount">Monto (USD)<span class="req">*</span></label>
                          <input id="op-amount" type="number" step="0.01" min="0.01" class="form-control text-end fw-semibold" formControlName="amount" />
                          <app-field-error [control]="paymentForm.controls.amount" /></div>
                        <div class="col-md-4"><label class="form-label" for="op-pay-method">Forma de pago</label>
                          <select id="op-pay-method" class="form-select" formControlName="methodPaymentId"><option [ngValue]="null">La registrada en el contrato</option>
                            @for (m of methods(); track m.methodPaymentId) { <option [ngValue]="m.methodPaymentId">{{ m.description }}</option> }</select></div>
                        <div class="col-md-8"><label class="form-label" for="op-ref">Referencia</label><input id="op-ref" class="form-control" formControlName="reference" maxlength="100" placeholder="Ej.: Mensualidad de diciembre" /></div>
                        <div class="col-md-4 d-flex align-items-end"><div class="op-summary w-100 py-2"><span class="l">Total a cobrar</span>
                          <span class="money money-lg">{{ (paymentForm.controls.amount.value ?? 0) | currency: 'USD' }}</span></div></div>
                        <div class="col-12 text-end"><button class="btn btn-primary" type="submit">Registrar pago</button></div>
                      </form>
                    }
                    @case ('service') {
                      <form class="row g-3" [formGroup]="serviceForm" (ngSubmit)="changeService()" novalidate>
                        <div class="col-md-6"><label class="form-label" for="op-ch-contract">Contrato vigente<span class="req">*</span></label>
                          <select id="op-ch-contract" class="form-select" formControlName="contractId"><option [ngValue]="null">Seleccione…</option>
                            @for (k of activeContracts(); track k.contractId) { <option [ngValue]="k.contractId">N.º {{ k.contractId }} · {{ k.serviceName }} ({{ k.speedMbps }} Mbps)</option> }</select>
                          <app-field-error [control]="serviceForm.controls.contractId" /></div>
                        <div class="col-md-6"><label class="form-label" for="op-ch-service">Nuevo servicio<span class="req">*</span></label>
                          <select id="op-ch-service" class="form-select" formControlName="newServiceId" aria-describedby="op-ch-help"><option [ngValue]="null">Seleccione…</option>
                            @for (s of changeOptions(); track s.serviceId) { <option [ngValue]="s.serviceId">{{ s.serviceName }} · {{ s.speedMbps }} Mbps · {{ s.price | currency: 'USD' }}</option> }</select>
                          <div class="form-text" id="op-ch-help">Solo planes de mayor o menor velocidad.</div>
                          <app-field-error [control]="serviceForm.controls.newServiceId" /></div>
                        <div class="col-12"><div class="note"><app-icon name="info" [size]="15" /><span>El contrato actual pasará a <strong>Sustituido</strong> y se creará uno nuevo en <strong>Renovación de servicio</strong> con la misma fecha de fin.</span></div></div>
                        <div class="col-12 text-end"><button class="btn btn-primary" type="submit">Cambiar servicio</button></div>
                      </form>
                    }
                    @case ('method') {
                      <form class="row g-3" [formGroup]="methodForm" (ngSubmit)="changeMethod()" novalidate>
                        <div class="col-md-6"><label class="form-label" for="op-m-contract">Contrato vigente<span class="req">*</span></label>
                          <select id="op-m-contract" class="form-select" formControlName="contractId"><option [ngValue]="null">Seleccione…</option>
                            @for (k of activeContracts(); track k.contractId) { <option [ngValue]="k.contractId">N.º {{ k.contractId }} · {{ k.serviceName }} ({{ k.methodPaymentDescription }})</option> }</select>
                          <app-field-error [control]="methodForm.controls.contractId" /></div>
                        <div class="col-md-6"><label class="form-label" for="op-m-method">Nueva forma de pago<span class="req">*</span></label>
                          <select id="op-m-method" class="form-select" formControlName="methodPaymentId"><option [ngValue]="null">Seleccione…</option>
                            @for (m of methods(); track m.methodPaymentId) { <option [ngValue]="m.methodPaymentId">{{ m.description }}</option> }</select>
                          <app-field-error [control]="methodForm.controls.methodPaymentId" /></div>
                        <div class="col-12 text-end"><button class="btn btn-primary" type="submit">Cambiar forma de pago</button></div>
                      </form>
                    }
                    @case ('cancel') {
                      <form class="row g-3" [formGroup]="cancelForm" (ngSubmit)="cancelContract()" novalidate>
                        <div class="col-md-6"><label class="form-label" for="op-c-contract">Contrato vigente<span class="req">*</span></label>
                          <select id="op-c-contract" class="form-select" formControlName="contractId"><option [ngValue]="null">Seleccione…</option>
                            @for (k of activeContracts(); track k.contractId) { <option [ngValue]="k.contractId">N.º {{ k.contractId }} · {{ k.serviceName }}</option> }</select>
                          <app-field-error [control]="cancelForm.controls.contractId" /></div>
                        <div class="col-md-6"><label class="form-label" for="op-c-reason">Motivo</label><input id="op-c-reason" class="form-control" formControlName="reason" maxlength="300" placeholder="Ej.: Cambio de domicilio" /></div>
                        <div class="col-12"><div class="note note-danger"><app-icon name="alert" [size]="15" /><span>La cancelación actualiza el estado del contrato y fija la fecha de fin en la fecha actual. Esta operación no se puede deshacer.</span></div></div>
                        <div class="col-12 text-end"><button class="btn btn-danger" type="submit">Cancelar contrato</button></div>
                      </form>
                    }
                    @case ('attention') {
                      <form [formGroup]="attentionForm" (ngSubmit)="registerAttention()" novalidate>
                        <label class="form-label" for="op-detail">Detalle de la atención<span class="req">*</span></label>
                        <textarea id="op-detail" class="form-control" rows="3" formControlName="detail" maxlength="500" placeholder="Describa la consulta o el trámite realizado"></textarea>
                        <div class="d-flex justify-content-between"><app-field-error [control]="attentionForm.controls.detail" />
                          <span class="form-text ms-auto">{{ attentionForm.controls.detail.value.length }}/500</span></div>
                        <div class="text-end mt-3"><button class="btn btn-primary" type="submit">Registrar atención</button></div>
                      </form>
                    }
                  }
                </div>
              </section>
            }
          } @else {
            <section class="panel">
              <app-empty-state icon="queue" title="Sin turno en atención" message="Llame un turno de la cola para iniciar la atención." />
            </section>
          }
        </div>

        <!-- Contratos e historial -->
        <div class="ws-col ws-side">
          <section class="panel">
            <div class="panel-header"><h2 class="panel-title">Contratos del cliente</h2><span class="count-badge">{{ contracts().length }}</span></div>
            @if (client()) {
              <div class="contract-list">
                @for (k of contracts(); track k.contractId) {
                  <div class="contract-item" [ngClass]="contractClass(k.statusId)">
                    <div class="top">
                      <div>
                        <div class="svc">{{ k.serviceName }} <span class="text-muted-2 fw-normal">· {{ k.speedMbps }} Mbps</span></div>
                        <div class="meta">N.º {{ k.contractId }} · {{ k.methodPaymentDescription }}</div>
                      </div>
                      <div class="price">{{ k.price | currency: 'USD' }}</div>
                    </div>
                    <div class="d-flex justify-content-between align-items-center mt-2">
                      <app-status-badge [status]="k.statusId" [label]="k.statusDescription" />
                      <span class="meta">{{ k.startDate | date: 'dd/MM/yy' }} – {{ k.endDate | date: 'dd/MM/yy' }}</span>
                    </div>
                  </div>
                } @empty { <app-empty-state icon="receipt" title="Sin contratos" message="El cliente aún no tiene contratos." /> }
              </div>
            } @else {
              <app-empty-state icon="receipt" title="Sin cliente seleccionado" message="Busque al cliente para ver sus contratos." />
            }
          </section>
          <section class="panel">
            <div class="panel-header"><h2 class="panel-title">Historial del turno</h2><span class="count-badge">{{ attentions().length }}</span></div>
            <ul class="history" aria-label="Atenciones registradas en el turno">
              @for (a of attentions(); track a.attentionId) {
                <li><span class="code">{{ a.attentionTypeId }}</span><span>{{ a.detail }}</span><span class="time">{{ a.attentionDate | date: 'shortTime' }} · {{ a.attentionTypeDescription }}</span></li>
              } @empty { <li class="d-block"><app-empty-state title="Sin atenciones" message="Aún no se registran atenciones en este turno." /></li> }
            </ul>
          </section>
        </div>
      </div>
    }`,
})
export class CashProcessComponent implements OnInit, OnDestroy {
  private cashesApi = inject(CashesApi);
  private turnsApi = inject(TurnsApi);
  private clientsApi = inject(ClientsApi);
  private contractsApi = inject(ContractsApi);
  private paymentsApi = inject(PaymentsApi);
  private attentionsApi = inject(AttentionsApi);
  private servicesApi = inject(ServicesApi);
  private catalogs = inject(CatalogsApi);
  private auth = inject(AuthService);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  private fb = inject(FormBuilder);
  private refresh?: Subscription;
  @ViewChild(ClientFormComponent) clientForm?: ClientFormComponent;

  readonly processes: { key: Process; label: string }[] = [
    { key: 'hire', label: 'Contratar' },
    { key: 'payment', label: 'Pago' },
    { key: 'service', label: 'Cambio de servicio' },
    { key: 'method', label: 'Forma de pago' },
    { key: 'cancel', label: 'Cancelación' },
    { key: 'attention', label: 'Atención general' },
  ];

  readonly me = computed(() => this.auth.user()?.username ?? '');
  readonly myCashes = signal<Cash[]>([]);
  readonly session = signal<CashSession | null>(null);
  readonly queue = signal<Turn[]>([]);
  readonly current = computed(() => this.queue().find(t => t.statusId === 'EAT' && t.cashierUsername === this.me()) ?? null);
  readonly pendingCount = computed(() => this.queue().filter(t => t.statusId === 'PEN').length);
  readonly client = signal<Client | null>(null);
  readonly notFound = signal(false);
  readonly busy = signal(false);
  readonly contracts = signal<Contract[]>([]);
  readonly activeContracts = computed(() => this.contracts().filter(c => c.statusId === 'VIG' || c.statusId === 'REN'));
  readonly attentions = signal<Attention[]>([]);
  readonly services = signal<InternetService[]>([]);
  readonly methods = signal<MethodPayment[]>([]);
  readonly process = signal<Process>('hire');
  readonly clientInitials = computed(() => {
    const c = this.client();
    return c ? `${c.name[0] ?? ''}${c.lastName[0] ?? ''}`.toUpperCase() : '';
  });

  searchForm = this.fb.nonNullable.group({ identification: ['', [Validators.required, AppValidators.identification]] });
  hireForm = this.fb.group({
    serviceId: [null as number | null, Validators.required],
    methodPaymentId: [null as number | null, Validators.required],
    termMonths: [12, [Validators.required, Validators.min(1), Validators.max(60)]],
  });
  paymentForm = this.fb.group({
    contractId: [null as number | null, Validators.required],
    amount: [null as number | null, [Validators.required, Validators.min(0.01)]],
    methodPaymentId: [null as number | null],
    reference: [''],
  });
  serviceForm = this.fb.group({ contractId: [null as number | null, Validators.required], newServiceId: [null as number | null, Validators.required] });
  methodForm = this.fb.group({ contractId: [null as number | null, Validators.required], methodPaymentId: [null as number | null, Validators.required] });
  cancelForm = this.fb.group({ contractId: [null as number | null, Validators.required], reason: [''] });
  attentionForm = this.fb.nonNullable.group({ detail: ['', [AppValidators.requiredTrim, Validators.maxLength(500)]] });

  private readonly hireServiceId = signal<number | null>(null);
  private readonly changeContractId = signal<number | null>(null);
  readonly selectedService = computed(() => this.services().find(s => s.serviceId === this.hireServiceId()) ?? null);
  readonly changeOptions = computed(() => {
    const contract = this.contracts().find(c => c.contractId === this.changeContractId());
    return this.services().filter(s => !contract || s.speedMbps !== contract.speedMbps);
  });

  ngOnInit(): void {
    this.servicesApi.list(true).subscribe(s => this.services.set(s));
    this.catalogs.methodPayments().subscribe(m => this.methods.set(m));
    this.hireForm.controls.serviceId.valueChanges.subscribe(v => this.hireServiceId.set(v));
    this.serviceForm.controls.contractId.valueChanges.subscribe(v => {
      this.changeContractId.set(v);
      this.serviceForm.controls.newServiceId.setValue(null);
    });
    this.cashesApi.session().subscribe(s => {
      if (s) this.startSession(s);
      else this.loadCashes();
    });
  }

  ngOnDestroy(): void { this.refresh?.unsubscribe(); }

  contractClass(statusId: string): string {
    switch (statusId) {
      case 'VIG': return 'is-active';
      case 'REN': return 'is-renewal';
      case 'SUS': return 'is-replaced';
      case 'CAN': return 'is-cancelled';
      default: return '';
    }
  }

  // ----- Caja -----
  loadCashes(): void { this.cashesApi.mine().subscribe(c => this.myCashes.set(c)); }

  openCash(c: Cash): void {
    this.cashesApi.open(c.cashId).subscribe({
      next: s => { this.toast.success(`${s.cashDescription} abierta.`); this.startSession(s); },
      error: () => this.loadCashes(),
    });
  }

  async closeCash(): Promise<void> {
    const s = this.session();
    if (!s) return;
    const ok = await this.confirm.ask({
      title: 'Cerrar caja', message: `Se cerrará ${s.cashDescription}. Otro cajero asignado podrá operarla.`,
      confirmText: 'Cerrar caja', tone: 'warning',
    });
    if (!ok) return;
    this.cashesApi.close(s.cashId).subscribe(() => {
      this.toast.success('Caja cerrada.');
      this.refresh?.unsubscribe();
      this.session.set(null);
      this.queue.set([]);
      this.clearClient();
      this.loadCashes();
    });
  }

  private startSession(s: CashSession): void {
    this.session.set(s);
    this.loadQueue();
    this.refresh?.unsubscribe();
    this.refresh = interval(20000).subscribe(() => this.loadQueue(true));
  }

  loadQueue(background = false): void {
    const s = this.session();
    if (!s) return;
    const previous = this.current()?.turnId;
    this.turnsApi.queue(s.cashId, background).subscribe(q => {
      this.queue.set(q);
      const current = this.current();
      if (current && current.turnId !== previous) this.loadAttentions();
    });
  }

  // ----- Turnos -----
  call(t: Turn): void {
    this.turnsApi.call(t.turnId).subscribe(() => {
      this.toast.info(`Atendiendo el turno ${t.description}.`);
      this.clearClient();
      this.loadQueue();
    });
  }

  finishTurn(t: Turn): void {
    this.turnsApi.finish(t.turnId).subscribe(() => {
      this.toast.success(`Turno ${t.description} finalizado.`);
      this.clearClient();
      this.attentions.set([]);
      this.loadQueue();
    });
  }

  async cancelTurn(t: Turn): Promise<void> {
    const ok = await this.confirm.ask({
      title: 'Anular turno', message: `El turno ${t.description} se marcará como anulado porque el cliente no se presentó.`,
      confirmText: 'Anular turno', tone: 'warning',
    });
    if (!ok) return;
    this.turnsApi.cancel(t.turnId).subscribe(() => {
      this.toast.warning(`Turno ${t.description} anulado.`);
      this.clearClient();
      this.attentions.set([]);
      this.loadQueue();
    });
  }

  // ----- Cliente -----
  searchClient(): void {
    this.searchForm.markAllAsTouched();
    if (this.searchForm.invalid) return;
    this.notFound.set(false);
    this.clientsApi.byIdentification(this.searchForm.getRawValue().identification).subscribe({
      next: c => this.selectClient(c),
      error: (e: HttpErrorResponse) => {
        if (e.status === 404) this.notFound.set(true);
        else this.toast.error(e.error?.message ?? 'No se pudo buscar el cliente.');
      },
    });
  }

  registerClient(body: ClientRequest): void {
    this.busy.set(true);
    this.clientsApi.create(body).subscribe({
      next: c => { this.busy.set(false); this.toast.success('Cliente registrado.'); this.selectClient(c); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); if (this.clientForm) applyServerErrors(this.clientForm.form, e); },
    });
  }

  clearClient(): void {
    this.client.set(null);
    this.notFound.set(false);
    this.contracts.set([]);
    this.searchForm.reset();
  }

  private selectClient(c: Client): void {
    this.client.set(c);
    this.notFound.set(false);
    if (!c.active) this.toast.warning('El cliente está inactivo; no podrá contratar ni registrar pagos.');
    this.loadContracts();
  }

  private loadContracts(): void {
    const c = this.client();
    if (c) this.contractsApi.list(c.clientId).subscribe(k => this.contracts.set(k));
  }

  private loadAttentions(): void {
    const t = this.current();
    if (t) this.attentionsApi.list(t.turnId).subscribe(a => this.attentions.set(a));
  }

  private done(message: string): void {
    this.toast.success(message);
    this.loadContracts();
    this.loadAttentions();
  }

  // ----- Procesos -----
  hire(): void {
    const t = this.current(), c = this.client();
    this.hireForm.markAllAsTouched();
    if (!t || !c || this.hireForm.invalid) return;
    const v = this.hireForm.getRawValue();
    this.contractsApi.create({ turnId: t.turnId, clientId: c.clientId, serviceId: v.serviceId!, methodPaymentId: v.methodPaymentId!, termMonths: v.termMonths! })
      .subscribe(k => { this.hireForm.reset({ serviceId: null, methodPaymentId: null, termMonths: 12 }); this.done(`Contrato #${k.contractId} creado.`); });
  }

  deviceNames(s: InternetService): string { return s.devices.map(d => d.deviceName).join(', '); }

  suggestAmount(): void {
    const k = this.contracts().find(c => c.contractId === this.paymentForm.controls.contractId.value);
    if (k) this.paymentForm.controls.amount.setValue(k.price);
  }

  pay(): void {
    const t = this.current();
    this.paymentForm.markAllAsTouched();
    if (!t || this.paymentForm.invalid) return;
    const v = this.paymentForm.getRawValue();
    this.paymentsApi.create({ turnId: t.turnId, contractId: v.contractId!, amount: v.amount, methodPaymentId: v.methodPaymentId, reference: v.reference?.trim() || null })
      .subscribe(p => { this.paymentForm.reset({ contractId: null, amount: null, methodPaymentId: null, reference: '' }); this.done(`Pago de ${p.amount.toFixed(2)} USD registrado.`); });
  }

  async changeService(): Promise<void> {
    const t = this.current();
    this.serviceForm.markAllAsTouched();
    if (!t || this.serviceForm.invalid) return;
    const v = this.serviceForm.getRawValue();
    const target = this.services().find(s => s.serviceId === v.newServiceId);
    const ok = await this.confirm.ask({
      title: 'Cambiar servicio', message: `El contrato N.º ${v.contractId} quedará sustituido y se creará uno nuevo con ${target?.serviceName ?? 'el plan seleccionado'}.`,
      confirmText: 'Cambiar servicio', tone: 'primary',
    });
    if (!ok) return;
    this.contractsApi.changeService(v.contractId!, t.turnId, v.newServiceId!)
      .subscribe(k => { this.serviceForm.reset(); this.done(`Servicio cambiado. Nuevo contrato #${k.contractId} en renovación.`); });
  }

  changeMethod(): void {
    const t = this.current();
    this.methodForm.markAllAsTouched();
    if (!t || this.methodForm.invalid) return;
    const v = this.methodForm.getRawValue();
    this.contractsApi.changePaymentMethod(v.contractId!, t.turnId, v.methodPaymentId!)
      .subscribe(() => { this.methodForm.reset(); this.done('Forma de pago actualizada.'); });
  }

  async cancelContract(): Promise<void> {
    const t = this.current();
    this.cancelForm.markAllAsTouched();
    if (!t || this.cancelForm.invalid) return;
    const v = this.cancelForm.getRawValue();
    const ok = await this.confirm.ask({
      title: 'Cancelar contrato', message: `El contrato N.º ${v.contractId} pasará a Cancelado y su fecha de fin será hoy. Esta operación no se puede deshacer.`,
      confirmText: 'Cancelar contrato', cancelText: 'Volver', tone: 'danger',
    });
    if (!ok) return;
    this.contractsApi.cancel(v.contractId!, t.turnId, v.reason?.trim() || null)
      .subscribe(() => { this.cancelForm.reset({ contractId: null, reason: '' }); this.done('Contrato cancelado.'); });
  }

  registerAttention(): void {
    const t = this.current(), c = this.client();
    this.attentionForm.markAllAsTouched();
    if (!t || !c || this.attentionForm.invalid) return;
    this.attentionsApi.create({ turnId: t.turnId, clientId: c.clientId, detail: this.attentionForm.getRawValue().detail.trim() })
      .subscribe(() => { this.attentionForm.reset(); this.done('Atención registrada.'); });
  }
}
