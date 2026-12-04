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
    <h1 class="h4 mb-3"><i class="bi bi-cash-coin me-2"></i>Procesos de caja</h1>

    <!-- 1. Apertura de caja -->
    @if (!session()) {
      <div class="card border-0 shadow-sm">
        <div class="card-header bg-white fw-semibold">Seleccione la caja a operar</div>
        <div class="card-body">
          <p class="small text-muted">Una caja solo puede ser operada por un cajero a la vez.</p>
          <div class="row g-3">
            @for (c of myCashes(); track c.cashId) {
              <div class="col-md-4">
                <div class="border rounded-3 p-3 h-100 d-flex flex-column">
                  <div class="fw-semibold">{{ c.cashDescription }}</div>
                  <div class="small mb-3" [class.text-danger]="c.sessionUsername" [class.text-success]="!c.sessionUsername">
                    @if (c.sessionUsername) { <i class="bi bi-lock-fill"></i> En uso por {{ c.sessionUsername }} } @else { <i class="bi bi-unlock"></i> Disponible }
                  </div>
                  <button class="btn btn-primary mt-auto" [disabled]="!c.active" (click)="openCash(c)"><i class="bi bi-box-arrow-in-right me-1"></i>Abrir caja</button>
                </div>
              </div>
            } @empty { <p class="text-muted">No tiene cajas asignadas. Solicite a su gestor que lo asigne a una caja.</p> }
          </div>
        </div>
      </div>
    } @else {
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3 p-3 bg-white rounded-3 shadow-sm">
        <div><i class="bi bi-safe2 text-success me-2"></i><strong>{{ session()!.cashDescription }}</strong>
          <span class="text-muted small ms-2">abierta desde {{ session()!.startDate | date: 'shortTime' }}</span></div>
        <div class="d-flex gap-2">
          <button class="btn btn-sm btn-outline-primary" (click)="loadQueue()"><i class="bi bi-arrow-clockwise"></i> Actualizar</button>
          <button class="btn btn-sm btn-outline-danger" (click)="closeCash()"><i class="bi bi-door-closed me-1"></i>Cerrar caja</button>
        </div>
      </div>

      <div class="row g-4">
        <!-- 2. Cola de turnos -->
        <div class="col-lg-3">
          <div class="card border-0 shadow-sm">
            <div class="card-header bg-white fw-semibold d-flex justify-content-between"><span>Turnos del día</span><span class="badge text-bg-primary">{{ queue().length }}</span></div>
            <ul class="list-group list-group-flush">
              @for (t of queue(); track t.turnId) {
                <li class="list-group-item d-flex justify-content-between align-items-center" [class.list-group-item-info]="t.statusId === 'EAT'">
                  <div><div class="fw-bold">{{ t.description }}</div><div class="small text-muted">{{ t.attentionTypeDescription }}</div></div>
                  @if (t.statusId === 'PEN') {
                    <button class="btn btn-sm btn-success" [disabled]="!!current()" (click)="call(t)">Llamar</button>
                  } @else { <app-status-badge [status]="t.statusId" [label]="t.cashierUsername === me() ? 'Atendiendo' : t.statusDescription" /> }
                </li>
              } @empty { <li class="list-group-item text-muted small">No hay turnos pendientes.</li> }
            </ul>
          </div>
        </div>

        <!-- 3. Atención del turno -->
        <div class="col-lg-9">
          @if (current(); as t) {
            <div class="card border-0 shadow-sm mb-3">
              <div class="card-body d-flex flex-wrap justify-content-between align-items-center gap-2">
                <div><span class="display-6 fw-bold me-3">{{ t.description }}</span><span class="text-muted">{{ t.attentionTypeDescription }}</span></div>
                <div class="d-flex gap-2">
                  <button class="btn btn-outline-warning" (click)="cancelTurn(t)"><i class="bi bi-person-x me-1"></i>No se presentó</button>
                  <button class="btn btn-success" (click)="finishTurn(t)"><i class="bi bi-check2-circle me-1"></i>Finalizar turno</button>
                </div>
              </div>
            </div>

            <!-- Cliente -->
            <div class="card border-0 shadow-sm mb-3">
              <div class="card-header bg-white fw-semibold">Cliente</div>
              <div class="card-body">
                @if (!client()) {
                  <form class="row g-2 align-items-start" [formGroup]="searchForm" (ngSubmit)="searchClient()" novalidate>
                    <div class="col-md-6">
                      <input class="form-control" formControlName="identification" maxlength="13" inputmode="numeric" placeholder="Identificación del cliente"
                             [class.is-invalid]="searchForm.controls.identification.invalid && searchForm.controls.identification.touched" />
                      <app-field-error [control]="searchForm.controls.identification" />
                    </div>
                    <div class="col-md-3"><button class="btn btn-primary w-100" type="submit"><i class="bi bi-search me-1"></i>Buscar</button></div>
                  </form>
                  @if (notFound()) {
                    <div class="alert alert-info mt-3 small mb-3">El cliente no está registrado. Complete sus datos para registrarlo.</div>
                    <app-client-form [client]="null" [identification]="searchForm.controls.identification.value" [busy]="busy()"
                      (saved)="registerClient($event)" (cancelled)="notFound.set(false)" />
                  }
                } @else {
                  <div class="d-flex flex-wrap justify-content-between gap-2">
                    <div>
                      <div class="fw-semibold fs-5">{{ client()!.name }} {{ client()!.lastName }}
                        @if (!client()!.active) { <span class="badge text-bg-danger ms-1">Inactivo</span> }</div>
                      <div class="small text-muted">CI/RUC {{ client()!.identification }} · {{ client()!.email }} · {{ client()!.phoneNumber }}</div>
                      <div class="small text-muted">{{ client()!.address }} ({{ client()!.referenceAddress }})</div>
                    </div>
                    <button class="btn btn-sm btn-outline-secondary align-self-start" (click)="clearClient()">Cambiar cliente</button>
                  </div>
                  <h6 class="mt-3">Contratos</h6>
                  <div class="table-responsive">
                    <table class="table table-sm align-middle">
                      <thead class="table-light"><tr><th>#</th><th>Servicio</th><th>Forma de pago</th><th>Inicio</th><th>Fin</th><th>Estado</th></tr></thead>
                      <tbody>
                        @for (k of contracts(); track k.contractId) {
                          <tr><td>{{ k.contractId }}</td><td>{{ k.serviceName }} ({{ k.speedMbps }} Mbps · {{ k.price | currency: 'USD' }})</td>
                            <td>{{ k.methodPaymentDescription }}</td><td>{{ k.startDate | date: 'shortDate' }}</td><td>{{ k.endDate | date: 'shortDate' }}</td>
                            <td><app-status-badge [status]="k.statusId" [label]="k.statusDescription" /></td></tr>
                        } @empty { <tr><td colspan="6" class="text-muted small">Sin contratos.</td></tr> }
                      </tbody>
                    </table>
                  </div>
                }
              </div>
            </div>

            <!-- 4. Procesos -->
            @if (client()) {
              <div class="card border-0 shadow-sm mb-3">
                <div class="card-header bg-white">
                  <ul class="nav nav-pills nav-fill flex-wrap gap-1 small">
                    @for (p of processes; track p.key) {
                      <li class="nav-item"><button class="nav-link" [class.active]="process() === p.key" (click)="process.set(p.key)">
                        <i class="bi me-1" [ngClass]="p.icon"></i>{{ p.label }}</button></li>
                    }
                  </ul>
                </div>
                <div class="card-body">
                  @switch (process()) {
                    @case ('hire') {
                      <form class="row g-3" [formGroup]="hireForm" (ngSubmit)="hire()" novalidate>
                        <div class="col-md-6"><label class="form-label">Servicio *</label>
                          <select class="form-select" formControlName="serviceId"><option [ngValue]="null">Seleccione…</option>
                            @for (s of services(); track s.serviceId) { <option [ngValue]="s.serviceId">{{ s.serviceName }} · {{ s.speedMbps }} Mbps · {{ s.price | currency: 'USD' }}</option> }</select>
                          <app-field-error [control]="hireForm.controls.serviceId" /></div>
                        <div class="col-md-4"><label class="form-label">Forma de pago *</label>
                          <select class="form-select" formControlName="methodPaymentId"><option [ngValue]="null">Seleccione…</option>
                            @for (m of methods(); track m.methodPaymentId) { <option [ngValue]="m.methodPaymentId">{{ m.description }}</option> }</select>
                          <app-field-error [control]="hireForm.controls.methodPaymentId" /></div>
                        <div class="col-md-2"><label class="form-label">Meses *</label>
                          <input type="number" class="form-control" formControlName="termMonths" min="1" max="60" />
                          <app-field-error [control]="hireForm.controls.termMonths" /></div>
                        @if (selectedService(); as s) {
                          <div class="col-12 small text-muted">Equipos incluidos: @for (d of s.devices; track d.deviceId) { <span class="badge text-bg-light border me-1">{{ d.deviceName }}</span> }</div>
                        }
                        <div class="col-12 text-end"><button class="btn btn-primary" type="submit">Contratar servicio</button></div>
                      </form>
                    }
                    @case ('payment') {
                      <form class="row g-3" [formGroup]="paymentForm" (ngSubmit)="pay()" novalidate>
                        <div class="col-md-5"><label class="form-label">Contrato *</label>
                          <select class="form-select" formControlName="contractId" (change)="suggestAmount()"><option [ngValue]="null">Seleccione…</option>
                            @for (k of activeContracts(); track k.contractId) { <option [ngValue]="k.contractId">#{{ k.contractId }} · {{ k.serviceName }}</option> }</select>
                          <app-field-error [control]="paymentForm.controls.contractId" /></div>
                        <div class="col-md-3"><label class="form-label">Monto (USD) *</label>
                          <input type="number" step="0.01" min="0.01" class="form-control" formControlName="amount" />
                          <app-field-error [control]="paymentForm.controls.amount" /></div>
                        <div class="col-md-4"><label class="form-label">Forma de pago</label>
                          <select class="form-select" formControlName="methodPaymentId"><option [ngValue]="null">La del contrato</option>
                            @for (m of methods(); track m.methodPaymentId) { <option [ngValue]="m.methodPaymentId">{{ m.description }}</option> }</select></div>
                        <div class="col-md-8"><label class="form-label">Referencia</label><input class="form-control" formControlName="reference" maxlength="100" /></div>
                        <div class="col-md-4 d-flex align-items-end justify-content-end"><button class="btn btn-primary" type="submit">Registrar pago</button></div>
                      </form>
                    }
                    @case ('service') {
                      <form class="row g-3" [formGroup]="serviceForm" (ngSubmit)="changeService()" novalidate>
                        <div class="col-md-6"><label class="form-label">Contrato vigente *</label>
                          <select class="form-select" formControlName="contractId"><option [ngValue]="null">Seleccione…</option>
                            @for (k of activeContracts(); track k.contractId) { <option [ngValue]="k.contractId">#{{ k.contractId }} · {{ k.serviceName }} ({{ k.speedMbps }} Mbps)</option> }</select>
                          <app-field-error [control]="serviceForm.controls.contractId" /></div>
                        <div class="col-md-6"><label class="form-label">Nuevo servicio (mayor o menor velocidad) *</label>
                          <select class="form-select" formControlName="newServiceId"><option [ngValue]="null">Seleccione…</option>
                            @for (s of changeOptions(); track s.serviceId) { <option [ngValue]="s.serviceId">{{ s.serviceName }} · {{ s.speedMbps }} Mbps · {{ s.price | currency: 'USD' }}</option> }</select>
                          <app-field-error [control]="serviceForm.controls.newServiceId" /></div>
                        <div class="col-12 small text-muted">El contrato actual pasará a <strong>Sustituido</strong> y se creará uno nuevo en <strong>Renovación</strong> con la misma fecha de fin.</div>
                        <div class="col-12 text-end"><button class="btn btn-primary" type="submit">Cambiar servicio</button></div>
                      </form>
                    }
                    @case ('method') {
                      <form class="row g-3" [formGroup]="methodForm" (ngSubmit)="changeMethod()" novalidate>
                        <div class="col-md-6"><label class="form-label">Contrato vigente *</label>
                          <select class="form-select" formControlName="contractId"><option [ngValue]="null">Seleccione…</option>
                            @for (k of activeContracts(); track k.contractId) { <option [ngValue]="k.contractId">#{{ k.contractId }} · {{ k.serviceName }} ({{ k.methodPaymentDescription }})</option> }</select>
                          <app-field-error [control]="methodForm.controls.contractId" /></div>
                        <div class="col-md-6"><label class="form-label">Nueva forma de pago *</label>
                          <select class="form-select" formControlName="methodPaymentId"><option [ngValue]="null">Seleccione…</option>
                            @for (m of methods(); track m.methodPaymentId) { <option [ngValue]="m.methodPaymentId">{{ m.description }}</option> }</select>
                          <app-field-error [control]="methodForm.controls.methodPaymentId" /></div>
                        <div class="col-12 text-end"><button class="btn btn-primary" type="submit">Cambiar forma de pago</button></div>
                      </form>
                    }
                    @case ('cancel') {
                      <form class="row g-3" [formGroup]="cancelForm" (ngSubmit)="cancelContract()" novalidate>
                        <div class="col-md-6"><label class="form-label">Contrato vigente *</label>
                          <select class="form-select" formControlName="contractId"><option [ngValue]="null">Seleccione…</option>
                            @for (k of activeContracts(); track k.contractId) { <option [ngValue]="k.contractId">#{{ k.contractId }} · {{ k.serviceName }}</option> }</select>
                          <app-field-error [control]="cancelForm.controls.contractId" /></div>
                        <div class="col-md-6"><label class="form-label">Motivo</label><input class="form-control" formControlName="reason" maxlength="300" /></div>
                        <div class="col-12 text-end"><button class="btn btn-danger" type="submit">Cancelar contrato</button></div>
                      </form>
                    }
                    @case ('attention') {
                      <form [formGroup]="attentionForm" (ngSubmit)="registerAttention()" novalidate>
                        <label class="form-label">Detalle de la atención *</label>
                        <textarea class="form-control" rows="3" formControlName="detail" maxlength="500"></textarea>
                        <app-field-error [control]="attentionForm.controls.detail" />
                        <div class="text-end mt-3"><button class="btn btn-primary" type="submit">Registrar atención</button></div>
                      </form>
                    }
                  }
                </div>
              </div>
            }

            <!-- Historial del turno -->
            <div class="card border-0 shadow-sm">
              <div class="card-header bg-white fw-semibold">Atenciones registradas en el turno</div>
              <ul class="list-group list-group-flush">
                @for (a of attentions(); track a.attentionId) {
                  <li class="list-group-item small"><span class="badge text-bg-dark me-2">{{ a.attentionTypeId }}</span>{{ a.detail }}
                    <span class="text-muted float-end">{{ a.attentionDate | date: 'shortTime' }}</span></li>
                } @empty { <li class="list-group-item small text-muted">Aún no se registran atenciones.</li> }
              </ul>
            </div>
          } @else {
            <div class="card border-0 shadow-sm"><div class="card-body text-center text-muted py-5">
              <i class="bi bi-hand-index fs-1"></i><p class="mt-2 mb-0">Llame un turno de la lista para iniciar la atención.</p></div></div>
          }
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
  private fb = inject(FormBuilder);
  private refresh?: Subscription;
  @ViewChild(ClientFormComponent) clientForm?: ClientFormComponent;

  readonly processes: { key: Process; label: string; icon: string }[] = [
    { key: 'hire', label: 'Contratar', icon: 'bi-file-earmark-plus' },
    { key: 'payment', label: 'Pago', icon: 'bi-cash' },
    { key: 'service', label: 'Cambio de servicio', icon: 'bi-arrow-left-right' },
    { key: 'method', label: 'Forma de pago', icon: 'bi-credit-card' },
    { key: 'cancel', label: 'Cancelación', icon: 'bi-x-octagon' },
    { key: 'attention', label: 'Atención general', icon: 'bi-chat-dots' },
  ];

  readonly me = computed(() => this.auth.user()?.username ?? '');
  readonly myCashes = signal<Cash[]>([]);
  readonly session = signal<CashSession | null>(null);
  readonly queue = signal<Turn[]>([]);
  readonly current = computed(() => this.queue().find(t => t.statusId === 'EAT' && t.cashierUsername === this.me()) ?? null);
  readonly client = signal<Client | null>(null);
  readonly notFound = signal(false);
  readonly busy = signal(false);
  readonly contracts = signal<Contract[]>([]);
  readonly activeContracts = computed(() => this.contracts().filter(c => c.statusId === 'VIG' || c.statusId === 'REN'));
  readonly attentions = signal<Attention[]>([]);
  readonly services = signal<InternetService[]>([]);
  readonly methods = signal<MethodPayment[]>([]);
  readonly process = signal<Process>('hire');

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

  // ----- Caja -----
  loadCashes(): void { this.cashesApi.mine().subscribe(c => this.myCashes.set(c)); }

  openCash(c: Cash): void {
    this.cashesApi.open(c.cashId).subscribe({
      next: s => { this.toast.success(`${s.cashDescription} abierta.`); this.startSession(s); },
      error: () => this.loadCashes(),
    });
  }

  closeCash(): void {
    const s = this.session();
    if (!s || !confirm('¿Cerrar la caja? Otro cajero asignado podrá operarla.')) return;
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

  cancelTurn(t: Turn): void {
    if (!confirm(`¿Anular el turno ${t.description}?`)) return;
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

  changeService(): void {
    const t = this.current();
    this.serviceForm.markAllAsTouched();
    if (!t || this.serviceForm.invalid) return;
    const v = this.serviceForm.getRawValue();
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

  cancelContract(): void {
    const t = this.current();
    this.cancelForm.markAllAsTouched();
    if (!t || this.cancelForm.invalid) return;
    if (!confirm('¿Confirma la cancelación del contrato?')) return;
    const v = this.cancelForm.getRawValue();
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
