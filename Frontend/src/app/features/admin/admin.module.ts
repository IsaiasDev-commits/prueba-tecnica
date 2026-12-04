import { HttpErrorResponse } from '@angular/common/http';
import { Component, NgModule, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { RouterModule, Routes } from '@angular/router';
import { Cash, CatalogItem, InternetService, MethodPayment, User } from '../../core/models/models';
import { CashesApi, CatalogsApi, ServicesApi, UsersApi } from '../../core/services/api.services';
import { ToastService } from '../../core/services/core.services';
import { UserFormComponent, applyServerErrors, pageOf } from '../../shared/components/shared-components';
import { ConfirmService } from '../../shared/components/ui-components';
import { SharedModule } from '../../shared/shared.module';
import { AppValidators } from '../../shared/validators/app-validators';

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]!.toUpperCase()).join('');
}

// ======================= Usuarios =======================
@Component({
  selector: 'app-admin-users',
  standalone: false,
  template: `
    <header class="page-header">
      <div>
        <div class="eyebrow">Administración</div>
        <h1 class="page-title">Usuarios</h1>
        <p class="page-subtitle">Gestores y cajeros: datos, estado, aprobación y carga masiva.</p>
      </div>
      <div class="page-actions"><button class="btn btn-primary" (click)="openCreate()">Nuevo usuario</button></div>
    </header>

    @if (counts()['PEN']) {
      <div class="callout" role="status">
        <span><strong>{{ counts()['PEN'] }} usuario(s)</strong> registrados por gestores esperan su aprobación.</span>
        @if (status() !== 'PEN') { <button class="btn btn-sm btn-warning" (click)="setStatus('PEN')">Revisar pendientes</button> }
      </div>
    }

    <section class="panel">
      <div class="toolbar">
        <div class="segmented" role="tablist" aria-label="Filtrar por estado">
          @for (t of statusTabs; track t.id) {
            <button type="button" role="tab" [class.active]="status() === t.id" [attr.aria-selected]="status() === t.id" (click)="setStatus(t.id)">
              {{ t.label }} <span class="n">{{ t.id ? (counts()[t.id] || 0) : all().length }}</span>
            </button>
          }
        </div>
        <div class="toolbar-grow">
          <label class="visually-hidden" for="u-search">Buscar usuario</label>
          <div class="search-input">
            <app-icon name="search" [size]="15" />
            <input id="u-search" class="form-control form-control-sm" [ngModel]="search()" (ngModelChange)="search.set($event); page.set(1)"
                   placeholder="Buscar por usuario, nombre o correo" />
          </div>
        </div>
        <div>
          <label class="visually-hidden" for="u-rol">Rol</label>
          <select id="u-rol" class="form-select form-select-sm" [ngModel]="rolId()" (ngModelChange)="rolId.set($event); page.set(1)">
            <option [ngValue]="null">Todos los roles</option><option [ngValue]="1">Administrador</option><option [ngValue]="2">Gestor</option><option [ngValue]="3">Cajero</option>
          </select>
        </div>
      </div>
      @if (!loaded()) { <app-skeleton [rows]="8" /> } @else {
        <div class="table-responsive">
          <table class="table table-hover data-table table-stack">
            <thead><tr><th style="min-width: 240px">Usuario</th><th>Correo</th><th>Rol</th><th>Estado</th><th>Último acceso</th><th class="col-actions">Acciones</th></tr></thead>
            <tbody>
              @for (u of pagedUsers(); track u.userId) {
                <tr [class.row-highlight]="u.statusId === 'PEN'">
                  <td data-label="Usuario">
                    <div class="d-flex align-items-center gap-2">
                      <span class="avatar d-none d-md-inline-flex" style="width: 30px; height: 30px; font-size: 0.6875rem" aria-hidden="true">{{ ini(u.fullName) }}</span>
                      <div><span class="fw-semibold">{{ u.username }}</span><span class="cell-sub">{{ u.fullName }}</span></div>
                    </div>
                  </td>
                  <td data-label="Correo">{{ u.email }}</td>
                  <td data-label="Rol">{{ u.rolName | titlecase }}</td>
                  <td data-label="Estado"><app-status-badge [status]="u.statusId" [label]="u.statusDescription" /></td>
                  <td data-label="Último acceso" class="col-date">{{ (u.lastLogin | date: 'short') ?? '—' }}</td>
                  <td class="col-actions">
                    @if (u.rolName !== 'ADMINISTRADOR') {
                      <div class="table-actions">
                        @if (u.statusId === 'PEN') {
                          <button class="btn btn-sm btn-teal" (click)="approve(u)">Aprobar</button>
                          <button class="btn btn-sm btn-ghost-danger" (click)="reject(u)">Rechazar</button>
                        } @else {
                          <select class="form-select form-select-sm" style="width: 124px" [ngModel]="u.statusId" (ngModelChange)="changeStatus(u, $event)"
                                  [attr.aria-label]="'Estado de ' + u.username">
                            <option value="ACT">Activo</option><option value="INA">Inactivo</option><option value="BLO">Bloqueado</option>
                          </select>
                        }
                        <button class="btn btn-sm btn-ghost-primary" title="Editar" (click)="openEdit(u)">Editar</button>
                        <button class="btn btn-sm btn-ghost-danger" title="Eliminar" (click)="remove(u)">Eliminar</button>
                      </div>
                    } @else { <span class="text-muted-2 small">Cuenta del sistema</span> }
                  </td>
                </tr>
              } @empty {
                <tr class="empty-row"><td colspan="6"><app-empty-state title="Sin resultados" message="No hay usuarios que coincidan con los filtros." /></td></tr>
              }
            </tbody>
          </table>
        </div>
        <app-paginator [total]="users().length" [page]="page()" [pageSize]="pageSize" (pageChange)="page.set($event)" />
      }
    </section>

    <app-bulk-upload title="Carga masiva de gestores y cajeros"
      [columns]="['username', 'fullname', 'email', 'password', 'rol']"
      [sample]="['cajero0001', 'Nombre Apellido', 'cajero@correo.com', 'Clave2025X', 'CAJERO']"
      [uploader]="bulkUpload" (uploaded)="load()" />

    <app-modal [open]="modalOpen()" [title]="editing() ? 'Editar usuario' : 'Nuevo usuario'" size="lg" (closed)="modalOpen.set(false)">
      <app-user-form [user]="editing()" [busy]="busy()" (saved)="save($event)" (cancelled)="modalOpen.set(false)" />
    </app-modal>`,
})
export class AdminUsersComponent implements OnInit {
  private api = inject(UsersApi);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  @ViewChild(UserFormComponent) userForm?: UserFormComponent;

  readonly statusTabs = [
    { id: '', label: 'Todos' }, { id: 'ACT', label: 'Activos' }, { id: 'PEN', label: 'Pendientes' },
    { id: 'BLO', label: 'Bloqueados' }, { id: 'INA', label: 'Inactivos' },
  ];
  readonly all = signal<User[]>([]);
  readonly loaded = signal(false);
  readonly status = signal('');
  readonly search = signal('');
  readonly rolId = signal<number | null>(null);
  readonly page = signal(1);
  readonly pageSize = 20;
  readonly modalOpen = signal(false);
  readonly editing = signal<User | null>(null);
  readonly busy = signal(false);
  bulkUpload = (file: File) => this.api.bulk(file);

  readonly counts = computed(() => {
    const c: Record<string, number> = {};
    for (const u of this.all()) c[u.statusId] = (c[u.statusId] ?? 0) + 1;
    return c;
  });

  /** Filtros aplicados sobre el listado completo que devuelve la API. */
  readonly users = computed(() => {
    const term = this.search().trim().toLowerCase();
    return this.all().filter(u =>
      (!this.status() || u.statusId === this.status()) &&
      (this.rolId() === null || u.rolId === this.rolId()) &&
      (!term || u.username.toLowerCase().includes(term) || u.fullName.toLowerCase().includes(term) || u.email.toLowerCase().includes(term)));
  });
  readonly pagedUsers = computed(() => pageOf(this.users(), this.page(), this.pageSize));

  ngOnInit(): void { this.load(); }

  load(): void {
    this.api.list().subscribe(u => {
      this.all.set(u);
      this.loaded.set(true);
      this.page.set(Math.min(this.page(), Math.max(1, Math.ceil(this.users().length / this.pageSize))));
    });
  }

  ini(name: string): string { return initials(name); }
  setStatus(id: string): void { this.status.set(id); this.page.set(1); }
  openCreate(): void { this.editing.set(null); this.modalOpen.set(true); }
  openEdit(u: User): void { this.editing.set(u); this.modalOpen.set(true); }

  save(v: { username: string; fullName: string; email: string; password: string; rolId: number }): void {
    this.busy.set(true);
    const user = this.editing();
    const request = user
      ? this.api.update(user.userId, { ...v, password: v.password || null })
      : this.api.create(v);
    request.subscribe({
      next: () => {
        this.busy.set(false);
        this.modalOpen.set(false);
        this.toast.success(user ? 'Usuario actualizado.' : 'Usuario registrado.');
        this.load();
      },
      error: (e: HttpErrorResponse) => {
        this.busy.set(false);
        if (this.userForm) applyServerErrors(this.userForm.form, e);
      },
    });
  }

  changeStatus(u: User, statusId: string): void {
    this.api.changeStatus(u.userId, statusId).subscribe({
      next: () => { this.toast.success(`Estado de ${u.username} actualizado.`); this.load(); },
      error: () => this.load(),
    });
  }

  approve(u: User): void { this.api.approve(u.userId).subscribe(() => { this.toast.success('Usuario aprobado.'); this.load(); }); }

  async reject(u: User): Promise<void> {
    if (!(await this.confirm.ask({ title: 'Rechazar usuario', message: `El usuario ${u.username} será rechazado y eliminado lógicamente.`, confirmText: 'Rechazar', tone: 'danger' }))) return;
    this.api.reject(u.userId).subscribe(() => { this.toast.success('Usuario rechazado.'); this.load(); });
  }

  async remove(u: User): Promise<void> {
    if (!(await this.confirm.ask({ title: 'Eliminar usuario', message: `Se eliminará lógicamente al usuario ${u.username}. Sus sesiones se cerrarán y se liberarán sus cajas.`, confirmText: 'Eliminar', tone: 'danger' }))) return;
    this.api.delete(u.userId).subscribe(() => { this.toast.success('Usuario eliminado.'); this.load(); });
  }
}

// ======================= Cajas =======================
@Component({
  selector: 'app-admin-cashes',
  standalone: false,
  template: `
    <header class="page-header">
      <div>
        <div class="eyebrow">Administración</div>
        <h1 class="page-title">Cajas</h1>
        <p class="page-subtitle">Cada caja admite hasta 2 cajeros asignados; solo uno puede operarla a la vez. La asignación la realiza el gestor.</p>
      </div>
      <div class="page-actions"><button class="btn btn-primary" (click)="openForm(null)">Nueva caja</button></div>
    </header>

    <div class="kpi-grid">
      <app-kpi tone="blue" label="Cajas activas" [value]="summary().active" [hint]="summary().total + ' registradas'" />
      <app-kpi tone="teal" label="En operación" [value]="summary().operating" hint="Con un cajero operando" />
      <app-kpi tone="green" label="Disponibles" [value]="summary().available" hint="Activas y sin operador" />
      <app-kpi tone="slate" label="Inactivas" [value]="summary().inactive" />
    </div>

    <section class="panel">
      @if (!loaded()) { <app-skeleton [rows]="6" /> } @else {
        <div class="table-responsive">
          <table class="table table-hover data-table table-stack">
            <thead><tr><th>Caja</th><th>Situación</th><th>Capacidad</th><th>Cajeros asignados</th><th class="col-actions">Acciones</th></tr></thead>
            <tbody>
              @for (c of cashes(); track c.cashId) {
                <tr>
                  <td data-label="Caja" class="fw-semibold">{{ c.cashDescription }}</td>
                  <td data-label="Situación">
                    @if (!c.active) { <span class="status status-neutral">Inactiva</span> }
                    @else if (c.sessionUsername) { <span class="status status-teal">En operación</span> }
                    @else { <span class="status status-success">Disponible</span> }
                  </td>
                  <td data-label="Capacidad">
                    <span class="capacity" [class.full]="c.users.length >= 2" [attr.aria-label]="c.users.length + ' de 2 cupos ocupados'">
                      <span class="slot" [class.on]="c.users.length >= 1"></span><span class="slot" [class.on]="c.users.length >= 2"></span>{{ c.users.length }}/2
                    </span>
                  </td>
                  <td data-label="Cajeros asignados">
                    <div class="d-flex flex-wrap gap-1 justify-content-end justify-content-md-start">
                      @for (u of c.users; track u.userId) {
                        <span class="person-chip" [class.is-operating]="u.userId === c.sessionUserId">
                          <span class="avatar" aria-hidden="true">{{ ini(u.fullName) }}</span>{{ u.username }}
                          @if (u.userId === c.sessionUserId) { <span class="small fw-semibold" style="color: #0F766E">· Operando</span> }
                        </span>
                      } @empty { <span class="text-muted-2">Sin asignar</span> }
                    </div>
                  </td>
                  <td class="col-actions">
                    <div class="table-actions">
                      <button class="btn btn-sm btn-ghost-primary" (click)="openForm(c)">Editar</button>
                      <button class="btn btn-sm btn-ghost-danger" (click)="remove(c)">Eliminar</button>
                    </div>
                  </td>
                </tr>
              } @empty { <tr class="empty-row"><td colspan="5"><app-empty-state title="Sin cajas" message="Registre la primera caja de atención." /></td></tr> }
            </tbody>
          </table>
        </div>
      }
    </section>
    <app-modal [open]="open()" [title]="editing() ? 'Editar caja' : 'Nueva caja'" (closed)="open.set(false)">
      <form [formGroup]="form" (ngSubmit)="save()" novalidate>
        <label class="form-label" for="cash-desc">Descripción<span class="req">*</span></label>
        <input id="cash-desc" class="form-control" formControlName="cashDescription" maxlength="50" placeholder="Ej.: Caja 01 · Agencia Centro"
               [class.is-invalid]="form.controls.cashDescription.invalid && form.controls.cashDescription.touched" />
        <app-field-error [control]="form.controls.cashDescription" />
        <div class="form-check form-switch mt-3">
          <input class="form-check-input" type="checkbox" id="cashActive" formControlName="active" />
          <label class="form-check-label" for="cashActive">Caja activa</label>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-outline-secondary" (click)="open.set(false)">Cancelar</button>
          <button class="btn btn-primary" type="submit">Guardar</button>
        </div>
      </form>
    </app-modal>`,
})
export class AdminCashesComponent implements OnInit {
  private api = inject(CashesApi);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  private fb = inject(FormBuilder);
  readonly cashes = signal<Cash[]>([]);
  readonly loaded = signal(false);
  readonly open = signal(false);
  readonly editing = signal<Cash | null>(null);
  form = this.fb.nonNullable.group({ cashDescription: ['', [AppValidators.requiredTrim, Validators.maxLength(50)]], active: [true] });

  readonly summary = computed(() => {
    const list = this.cashes();
    return {
      total: list.length,
      active: list.filter(c => c.active).length,
      inactive: list.filter(c => !c.active).length,
      operating: list.filter(c => c.active && c.sessionUsername).length,
      available: list.filter(c => c.active && !c.sessionUsername).length,
    };
  });

  ngOnInit(): void { this.load(); }
  load(): void { this.api.list().subscribe(c => { this.cashes.set(c); this.loaded.set(true); }); }
  ini(name: string): string { return initials(name); }

  openForm(c: Cash | null): void {
    this.editing.set(c);
    this.form.reset({ cashDescription: c?.cashDescription ?? '', active: c?.active ?? true });
    this.open.set(true);
  }

  save(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const body = { cashDescription: v.cashDescription.trim(), active: v.active };
    const c = this.editing();
    (c ? this.api.update(c.cashId, body) : this.api.create(body)).subscribe(() => {
      this.toast.success('Caja guardada.');
      this.open.set(false);
      this.load();
    });
  }

  async remove(c: Cash): Promise<void> {
    if (!(await this.confirm.ask({ title: 'Eliminar caja', message: `Se eliminará lógicamente ${c.cashDescription} y se liberarán sus cajeros asignados.`, confirmText: 'Eliminar', tone: 'danger' }))) return;
    this.api.delete(c.cashId).subscribe(() => { this.toast.success('Caja eliminada.'); this.load(); });
  }
}

// ======================= Servicios =======================
@Component({
  selector: 'app-admin-services',
  standalone: false,
  template: `
    <header class="page-header">
      <div>
        <div class="eyebrow">Administración</div>
        <h1 class="page-title">Servicios de internet</h1>
        <p class="page-subtitle">Planes disponibles para contratación, con velocidad, precio mensual y equipos incluidos.</p>
      </div>
      <div class="page-actions"><button class="btn btn-primary" (click)="openForm(null)">Nuevo servicio</button></div>
    </header>
    <section class="panel">
      <div class="toolbar">
        <div class="segmented" role="tablist" aria-label="Filtrar servicios">
          <button type="button" role="tab" [class.active]="view() === 'all'" [attr.aria-selected]="view() === 'all'" (click)="view.set('all')">Todos <span class="n">{{ services().length }}</span></button>
          <button type="button" role="tab" [class.active]="view() === 'active'" [attr.aria-selected]="view() === 'active'" (click)="view.set('active')">Disponibles <span class="n">{{ activeCount() }}</span></button>
          <button type="button" role="tab" [class.active]="view() === 'inactive'" [attr.aria-selected]="view() === 'inactive'" (click)="view.set('inactive')">Inactivos <span class="n">{{ services().length - activeCount() }}</span></button>
        </div>
      </div>
      @if (!loaded()) { <app-skeleton [rows]="5" /> } @else {
        <div class="table-responsive">
          <table class="table table-hover data-table table-stack">
            <thead><tr><th>Plan</th><th>Velocidad</th><th class="text-end">Precio mensual</th><th>Equipos incluidos</th><th>Estado</th><th class="col-actions">Acciones</th></tr></thead>
            <tbody>
              @for (s of visible(); track s.serviceId) {
                <tr>
                  <td data-label="Plan"><span class="fw-semibold">{{ s.serviceName }}</span><span class="cell-sub">{{ s.serviceDescription }}</span></td>
                  <td data-label="Velocidad"><span class="speed-pill">{{ s.speedMbps }}<span class="u">Mbps</span></span></td>
                  <td data-label="Precio mensual" class="text-end"><span class="money" style="font-size: 0.9375rem">{{ s.price | currency: 'USD' }}</span></td>
                  <td data-label="Equipos incluidos">
                    @for (d of s.devices; track d.deviceId) { <span class="device-chip">{{ d.deviceName }}</span> } @empty { <span class="text-muted-2">—</span> }
                  </td>
                  <td data-label="Estado"><app-status-badge [status]="s.active ? 'ACT' : 'INA'" [label]="s.active ? 'Disponible' : 'Inactivo'" /></td>
                  <td class="col-actions">
                    <div class="table-actions">
                      <button class="btn btn-sm btn-ghost-primary" (click)="openForm(s)">Editar</button>
                      <button class="btn btn-sm btn-ghost-danger" (click)="remove(s)">Eliminar</button>
                    </div>
                  </td>
                </tr>
              } @empty { <tr class="empty-row"><td colspan="6"><app-empty-state title="Sin servicios" message="No hay planes para el filtro seleccionado." /></td></tr> }
            </tbody>
          </table>
        </div>
      }
    </section>
    <app-modal [open]="open()" [title]="editing() ? 'Editar servicio' : 'Nuevo servicio'" size="lg" (closed)="open.set(false)">
      <form [formGroup]="form" (ngSubmit)="save()" novalidate>
        <fieldset class="form-section">
          <legend class="form-section-title w-100">Información del plan</legend>
          <div class="row g-3">
            <div class="col-md-8"><label class="form-label" for="svc-name">Nombre del servicio<span class="req">*</span></label>
              <input id="svc-name" class="form-control" formControlName="serviceName" maxlength="100" [class.is-invalid]="bad('serviceName')" />
              <app-field-error [control]="form.controls.serviceName" /></div>
            <div class="col-md-4 d-flex align-items-end">
              <div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" id="svcActive" formControlName="active" />
                <label class="form-check-label" for="svcActive">Disponible para contratar</label></div></div>
            <div class="col-12"><label class="form-label" for="svc-desc">Descripción<span class="req">*</span></label>
              <input id="svc-desc" class="form-control" formControlName="serviceDescription" maxlength="150" [class.is-invalid]="bad('serviceDescription')" />
              <app-field-error [control]="form.controls.serviceDescription" /></div>
          </div>
        </fieldset>
        <fieldset class="form-section">
          <legend class="form-section-title w-100">Condiciones comerciales</legend>
          <div class="row g-3">
            <div class="col-md-4"><label class="form-label" for="svc-speed">Velocidad (Mbps)<span class="req">*</span></label>
              <input id="svc-speed" class="form-control" type="number" min="1" formControlName="speedMbps" [class.is-invalid]="bad('speedMbps')" />
              <app-field-error [control]="form.controls.speedMbps" /></div>
            <div class="col-md-4"><label class="form-label" for="svc-price">Precio mensual (USD)<span class="req">*</span></label>
              <input id="svc-price" class="form-control" type="number" min="0.01" step="0.01" formControlName="price" [class.is-invalid]="bad('price')" />
              <app-field-error [control]="form.controls.price" /></div>
            <div class="col-12"><label class="form-label" for="svc-devices">Equipos incluidos</label>
              <input id="svc-devices" class="form-control" formControlName="devices" placeholder="Router WiFi 6, ONT GPON" aria-describedby="svc-devices-help" />
              <div class="form-text" id="svc-devices-help">Separe los equipos con comas.</div></div>
          </div>
        </fieldset>
        <div class="form-actions">
          <button type="button" class="btn btn-outline-secondary" (click)="open.set(false)">Cancelar</button>
          <button class="btn btn-primary" type="submit">Guardar</button>
        </div>
      </form>
    </app-modal>`,
})
export class AdminServicesComponent implements OnInit {
  private api = inject(ServicesApi);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  private fb = inject(FormBuilder);
  readonly services = signal<InternetService[]>([]);
  readonly loaded = signal(false);
  readonly view = signal<'all' | 'active' | 'inactive'>('all');
  readonly open = signal(false);
  readonly editing = signal<InternetService | null>(null);
  readonly activeCount = computed(() => this.services().filter(s => s.active).length);
  readonly visible = computed(() => this.services().filter(s => this.view() === 'all' || (this.view() === 'active') === s.active));
  form = this.fb.nonNullable.group({
    serviceName: ['', [AppValidators.requiredTrim, Validators.maxLength(100)]],
    serviceDescription: ['', [AppValidators.requiredTrim, Validators.maxLength(150)]],
    speedMbps: [100, [Validators.required, Validators.min(1), Validators.max(100000)]],
    price: [20, [Validators.required, Validators.min(0.01)]],
    active: [true],
    devices: [''],
  });

  ngOnInit(): void { this.load(); }
  load(): void { this.api.list().subscribe(s => { this.services.set(s); this.loaded.set(true); }); }
  bad(name: keyof typeof this.form.controls): boolean { const c = this.form.controls[name]; return c.invalid && c.touched; }

  openForm(s: InternetService | null): void {
    this.editing.set(s);
    this.form.reset({
      serviceName: s?.serviceName ?? '', serviceDescription: s?.serviceDescription ?? '', speedMbps: s?.speedMbps ?? 100,
      price: s?.price ?? 20, active: s?.active ?? true, devices: s?.devices.map(d => d.deviceName).join(', ') ?? '',
    });
    this.open.set(true);
  }

  save(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const body = {
      serviceName: v.serviceName.trim(), serviceDescription: v.serviceDescription.trim(), speedMbps: v.speedMbps, price: v.price,
      active: v.active, devices: v.devices.split(',').map(d => d.trim()).filter(d => d.length > 0),
    };
    const s = this.editing();
    (s ? this.api.update(s.serviceId, body) : this.api.create(body)).subscribe(() => {
      this.toast.success('Servicio guardado.');
      this.open.set(false);
      this.load();
    });
  }

  async remove(s: InternetService): Promise<void> {
    if (!(await this.confirm.ask({ title: 'Eliminar servicio', message: `Se eliminará lógicamente el plan ${s.serviceName}. No es posible si tiene contratos vigentes.`, confirmText: 'Eliminar', tone: 'danger' }))) return;
    this.api.delete(s.serviceId).subscribe(() => { this.toast.success('Servicio eliminado.'); this.load(); });
  }
}

// ======================= Catálogos =======================
@Component({
  selector: 'app-admin-catalogs',
  standalone: false,
  template: `
    <header class="page-header">
      <div>
        <div class="eyebrow">Administración</div>
        <h1 class="page-title">Catálogos</h1>
        <p class="page-subtitle">Formas de pago y tipos de atención utilizados en caja y en la generación de turnos.</p>
      </div>
    </header>
    <div class="grid-2">
      <section class="panel">
        <div class="panel-header"><h2 class="panel-title">Formas de pago</h2><span class="count-badge">{{ methods().length }}</span></div>
        <form class="toolbar" [formGroup]="methodForm" (ngSubmit)="addMethod()">
          <div class="toolbar-grow">
            <label class="form-label" for="mp-new">Nueva forma de pago</label>
            <input id="mp-new" class="form-control form-control-sm" formControlName="description" maxlength="50" placeholder="Ej.: Débito automático" />
          </div>
          <button class="btn btn-sm btn-primary" type="submit" [disabled]="methodForm.invalid">Agregar</button>
        </form>
        <table class="table table-hover data-table">
          <thead><tr><th>Descripción</th><th class="col-actions">Acciones</th></tr></thead>
          <tbody>
            @for (m of methods(); track m.methodPaymentId) {
              <tr>
                <td>
                  @if (editingMethod === m.methodPaymentId) {
                    <input class="form-control form-control-sm" [(ngModel)]="editText" maxlength="50" aria-label="Descripción de la forma de pago" (keydown.enter)="saveMethod(m)" (keydown.escape)="editingMethod = null" />
                  } @else { {{ m.description }} }
                </td>
                <td class="col-actions">
                  <div class="table-actions">
                    @if (editingMethod === m.methodPaymentId) {
                      <button class="btn btn-sm btn-primary" (click)="saveMethod(m)">Guardar</button>
                      <button class="btn btn-sm btn-ghost" (click)="editingMethod = null">Cancelar</button>
                    } @else {
                      <button class="btn btn-sm btn-ghost-primary" (click)="editingMethod = m.methodPaymentId; editingType = null; editText = m.description">Editar</button>
                      <button class="btn btn-sm btn-ghost-danger" (click)="removeMethod(m)">Eliminar</button>
                    }
                  </div>
                </td>
              </tr>
            } @empty { <tr class="empty-row"><td colspan="2">Sin registros.</td></tr> }
          </tbody>
        </table>
      </section>
      <section class="panel">
        <div class="panel-header"><h2 class="panel-title">Tipos de atención</h2><span class="panel-meta">El código es el prefijo del turno (AC0001)</span></div>
        <form class="toolbar" [formGroup]="typeForm" (ngSubmit)="addType()">
          <div style="width: 90px">
            <label class="form-label" for="at-code">Código</label>
            <input id="at-code" class="form-control form-control-sm text-uppercase text-mono" formControlName="code" maxlength="2" placeholder="XX" />
          </div>
          <div class="toolbar-grow">
            <label class="form-label" for="at-desc">Descripción</label>
            <input id="at-desc" class="form-control form-control-sm" formControlName="description" maxlength="100" />
          </div>
          <button class="btn btn-sm btn-primary" type="submit" [disabled]="typeForm.invalid">Agregar</button>
          <div class="w-100"><app-field-error [control]="typeForm.controls.code" /></div>
        </form>
        <table class="table table-hover data-table">
          <thead><tr><th style="width: 90px">Código</th><th>Descripción</th><th class="col-actions">Acciones</th></tr></thead>
          <tbody>
            @for (t of types(); track t.id) {
              <tr>
                <td><span class="turn-code-badge">{{ t.id }}</span></td>
                <td>
                  @if (editingType === t.id) {
                    <input class="form-control form-control-sm" [(ngModel)]="editText" maxlength="100" aria-label="Descripción del tipo de atención" (keydown.enter)="saveType(t)" (keydown.escape)="editingType = null" />
                  } @else { {{ t.description }} }
                </td>
                <td class="col-actions">
                  <div class="table-actions">
                    @if (editingType === t.id) {
                      <button class="btn btn-sm btn-primary" (click)="saveType(t)">Guardar</button>
                      <button class="btn btn-sm btn-ghost" (click)="editingType = null">Cancelar</button>
                    } @else {
                      <button class="btn btn-sm btn-ghost-primary" (click)="editingType = t.id; editingMethod = null; editText = t.description">Editar</button>
                      <button class="btn btn-sm btn-ghost-danger" (click)="removeType(t)">Eliminar</button>
                    }
                  </div>
                </td>
              </tr>
            } @empty { <tr class="empty-row"><td colspan="3">Sin registros.</td></tr> }
          </tbody>
        </table>
      </section>
    </div>`,
  // Una descripción larga sin espacios (hasta 50 caracteres) no debe ensanchar la tabla en móvil: solo parte esas palabras.
  styles: ['.data-table td:not(.col-actions) { overflow-wrap: anywhere; }'],
})
export class AdminCatalogsComponent implements OnInit {
  private api = inject(CatalogsApi);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  private fb = inject(FormBuilder);
  readonly methods = signal<MethodPayment[]>([]);
  readonly types = signal<CatalogItem[]>([]);
  editingMethod: number | null = null;
  editingType: string | null = null;
  editText = '';
  methodForm = this.fb.nonNullable.group({ description: ['', [AppValidators.requiredTrim, Validators.maxLength(50)]] });
  typeForm = this.fb.nonNullable.group({
    code: ['', [Validators.required, AppValidators.attentionType]],
    description: ['', [AppValidators.requiredTrim, Validators.maxLength(100)]],
  });

  ngOnInit(): void {
    this.loadMethods();
    this.loadTypes();
    this.typeForm.controls.code.valueChanges.subscribe(v => {
      if (v !== v.toUpperCase()) this.typeForm.controls.code.setValue(v.toUpperCase(), { emitEvent: false });
    });
  }

  loadMethods(): void { this.api.methodPayments().subscribe(m => this.methods.set(m)); }
  loadTypes(): void { this.api.attentionTypes().subscribe(t => this.types.set(t)); }

  addMethod(): void {
    this.api.createMethodPayment(this.methodForm.getRawValue().description.trim()).subscribe(() => {
      this.toast.success('Forma de pago creada.');
      this.methodForm.reset();
      this.loadMethods();
    });
  }

  saveMethod(m: MethodPayment): void {
    const description = this.editText.trim();
    if (!description) { this.toast.warning('La descripción es obligatoria.'); return; }
    if (description === m.description) { this.editingMethod = null; return; }
    this.api.updateMethodPayment(m.methodPaymentId, description).subscribe(() => {
      this.toast.success('Actualizado.');
      this.editingMethod = null;
      this.loadMethods();
    });
  }

  async removeMethod(m: MethodPayment): Promise<void> {
    if (!(await this.confirm.ask({ title: 'Eliminar forma de pago', message: `Se eliminará «${m.description}». No es posible si está en uso por contratos vigentes.`, confirmText: 'Eliminar', tone: 'danger' }))) return;
    this.api.deleteMethodPayment(m.methodPaymentId).subscribe(() => { this.toast.success('Eliminado.'); this.loadMethods(); });
  }

  addType(): void {
    const v = this.typeForm.getRawValue();
    this.api.createAttentionType(v.code.toUpperCase(), v.description.trim()).subscribe(() => {
      this.toast.success('Tipo de atención creado.');
      this.typeForm.reset();
      this.loadTypes();
    });
  }

  saveType(t: CatalogItem): void {
    const description = this.editText.trim();
    if (!description) { this.toast.warning('La descripción es obligatoria.'); return; }
    if (description === t.description) { this.editingType = null; return; }
    this.api.updateAttentionType(t.id, description).subscribe(() => {
      this.toast.success('Actualizado.');
      this.editingType = null;
      this.loadTypes();
    });
  }

  async removeType(t: CatalogItem): Promise<void> {
    if (!(await this.confirm.ask({ title: 'Eliminar tipo de atención', message: `Se eliminará el tipo ${t.id} – ${t.description}.`, confirmText: 'Eliminar', tone: 'danger' }))) return;
    this.api.deleteAttentionType(t.id).subscribe(() => { this.toast.success('Eliminado.'); this.loadTypes(); });
  }
}

const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'users' },
  { path: 'users', component: AdminUsersComponent, title: 'Usuarios' },
  { path: 'cashes', component: AdminCashesComponent, title: 'Cajas' },
  { path: 'services', component: AdminServicesComponent, title: 'Servicios' },
  { path: 'catalogs', component: AdminCatalogsComponent, title: 'Catálogos' },
];

@NgModule({
  declarations: [AdminUsersComponent, AdminCashesComponent, AdminServicesComponent, AdminCatalogsComponent],
  imports: [SharedModule, RouterModule.forChild(routes)],
})
export class AdminModule {}
