import { HttpErrorResponse } from '@angular/common/http';
import { Component, NgModule, OnInit, ViewChild, inject, signal } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { RouterModule, Routes } from '@angular/router';
import { Cash, CatalogItem, InternetService, MethodPayment, User } from '../../core/models/models';
import { CashesApi, CatalogsApi, ServicesApi, UsersApi } from '../../core/services/api.services';
import { ToastService } from '../../core/services/core.services';
import { UserFormComponent, applyServerErrors } from '../../shared/components/shared-components';
import { SharedModule } from '../../shared/shared.module';
import { AppValidators } from '../../shared/validators/app-validators';

// ======================= Usuarios =======================
@Component({
  selector: 'app-admin-users',
  standalone: false,
  template: `
    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
      <h1 class="h4 mb-0"><i class="bi bi-people me-2"></i>Usuarios gestores y cajeros</h1>
      <button class="btn btn-primary" (click)="openCreate()"><i class="bi bi-person-plus me-1"></i>Nuevo usuario</button>
    </div>

    <div class="card border-0 shadow-sm mb-3">
      <div class="card-body">
        <form class="row g-2 align-items-end" [formGroup]="filter" (ngSubmit)="load()">
          <div class="col-md-4"><label class="form-label small mb-0">Buscar</label>
            <input class="form-control form-control-sm" formControlName="search" placeholder="Usuario, nombre o correo" /></div>
          <div class="col-md-3"><label class="form-label small mb-0">Rol</label>
            <select class="form-select form-select-sm" formControlName="rolId">
              <option [ngValue]="null">Todos</option><option [ngValue]="1">Administrador</option><option [ngValue]="2">Gestor</option><option [ngValue]="3">Cajero</option>
            </select></div>
          <div class="col-md-3"><label class="form-label small mb-0">Estado</label>
            <select class="form-select form-select-sm" formControlName="statusId">
              <option [ngValue]="null">Todos</option>
              @for (s of statuses(); track s.id) { <option [ngValue]="s.id">{{ s.description }}</option> }
            </select></div>
          <div class="col-md-2"><button class="btn btn-sm btn-outline-primary w-100" type="submit"><i class="bi bi-search me-1"></i>Filtrar</button></div>
        </form>
      </div>
    </div>

    <div class="card border-0 shadow-sm mb-4">
      <div class="table-responsive">
        <table class="table table-hover align-middle mb-0">
          <thead class="table-light"><tr><th>Usuario</th><th>Nombre</th><th>Correo</th><th>Rol</th><th>Estado</th><th>Último acceso</th><th class="text-end">Acciones</th></tr></thead>
          <tbody>
            @for (u of users(); track u.userId) {
              <tr>
                <td class="fw-semibold">{{ u.username }}</td><td>{{ u.fullName }}</td><td>{{ u.email }}</td><td>{{ u.rolName }}</td>
                <td><app-status-badge [status]="u.statusId" [label]="u.statusDescription" /></td>
                <td class="small">{{ u.lastLogin | date: 'short' }}</td>
                <td class="text-end text-nowrap">
                  @if (u.rolName !== 'ADMINISTRADOR') {
                    @if (u.statusId === 'PEN') {
                      <button class="btn btn-sm btn-success me-1" title="Aprobar" (click)="approve(u)"><i class="bi bi-check-lg"></i></button>
                      <button class="btn btn-sm btn-outline-danger me-1" title="Rechazar" (click)="reject(u)"><i class="bi bi-x-lg"></i></button>
                    } @else {
                      <select class="form-select form-select-sm d-inline-block w-auto me-1" [ngModel]="u.statusId" (ngModelChange)="changeStatus(u, $event)" title="Estado">
                        <option value="ACT">Activo</option><option value="INA">Inactivo</option><option value="BLO">Bloqueado</option>
                      </select>
                    }
                    <button class="btn btn-sm btn-outline-primary me-1" title="Editar" (click)="openEdit(u)"><i class="bi bi-pencil"></i></button>
                    <button class="btn btn-sm btn-outline-danger" title="Eliminar" (click)="remove(u)"><i class="bi bi-trash"></i></button>
                  }
                </td>
              </tr>
            } @empty { <tr><td colspan="7" class="text-center text-muted py-4">No hay usuarios.</td></tr> }
          </tbody>
        </table>
      </div>
    </div>

    <app-bulk-upload title="Carga masiva de gestores y cajeros (.xlsx / .csv)"
      [columns]="['username', 'fullname', 'email', 'password', 'rol']"
      [sample]="['cajero0001', 'Nombre Apellido', 'cajero@correo.com', 'Clave2025X', 'CAJERO']"
      [uploader]="bulkUpload" (uploaded)="load()" />

    <app-modal [open]="modalOpen()" [title]="editing() ? 'Editar usuario' : 'Nuevo usuario'" size="lg" (closed)="modalOpen.set(false)">
      <app-user-form [user]="editing()" [busy]="busy()" (saved)="save($event)" (cancelled)="modalOpen.set(false)" />
    </app-modal>`,
})
export class AdminUsersComponent implements OnInit {
  private api = inject(UsersApi);
  private catalogs = inject(CatalogsApi);
  private toast = inject(ToastService);
  private fb = inject(FormBuilder);
  @ViewChild(UserFormComponent) userForm?: UserFormComponent;

  readonly users = signal<User[]>([]);
  readonly statuses = signal<CatalogItem[]>([]);
  readonly modalOpen = signal(false);
  readonly editing = signal<User | null>(null);
  readonly busy = signal(false);
  filter = this.fb.group({ search: [''], rolId: [null as number | null], statusId: [null as string | null] });
  bulkUpload = (file: File) => this.api.bulk(file);

  ngOnInit(): void {
    this.catalogs.userStatuses().subscribe(s => this.statuses.set(s));
    this.load();
  }

  load(): void {
    const f = this.filter.getRawValue();
    this.api.list({ search: f.search, rolId: f.rolId, statusId: f.statusId }).subscribe(u => this.users.set(u));
  }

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

  reject(u: User): void {
    if (!confirm(`¿Rechazar al usuario ${u.username}?`)) return;
    this.api.reject(u.userId).subscribe(() => { this.toast.success('Usuario rechazado.'); this.load(); });
  }

  remove(u: User): void {
    if (!confirm(`¿Eliminar al usuario ${u.username}? (eliminación lógica)`)) return;
    this.api.delete(u.userId).subscribe(() => { this.toast.success('Usuario eliminado.'); this.load(); });
  }
}

// ======================= Cajas =======================
@Component({
  selector: 'app-admin-cashes',
  standalone: false,
  template: `
    <div class="d-flex justify-content-between align-items-center mb-3">
      <h1 class="h4 mb-0"><i class="bi bi-safe me-2"></i>Cajas</h1>
      <button class="btn btn-primary" (click)="openForm(null)"><i class="bi bi-plus-lg me-1"></i>Nueva caja</button>
    </div>
    <div class="card border-0 shadow-sm">
      <div class="table-responsive">
        <table class="table table-hover align-middle mb-0">
          <thead class="table-light"><tr><th>Caja</th><th>Estado</th><th>Cajeros asignados (máx. 2)</th><th>En uso por</th><th class="text-end">Acciones</th></tr></thead>
          <tbody>
            @for (c of cashes(); track c.cashId) {
              <tr>
                <td class="fw-semibold">{{ c.cashDescription }}</td>
                <td><app-status-badge [status]="c.active ? 'ACT' : 'INA'" [label]="c.active ? 'Activa' : 'Inactiva'" /></td>
                <td>@for (u of c.users; track u.userId) { <span class="badge text-bg-light border me-1">{{ u.username }}</span> } @empty { <span class="text-muted small">Sin asignar</span> }</td>
                <td>{{ c.sessionUsername ?? '—' }}</td>
                <td class="text-end text-nowrap">
                  <button class="btn btn-sm btn-outline-primary me-1" (click)="openForm(c)"><i class="bi bi-pencil"></i></button>
                  <button class="btn btn-sm btn-outline-danger" (click)="remove(c)"><i class="bi bi-trash"></i></button>
                </td>
              </tr>
            } @empty { <tr><td colspan="5" class="text-center text-muted py-4">No hay cajas.</td></tr> }
          </tbody>
        </table>
      </div>
    </div>
    <app-modal [open]="open()" [title]="editing() ? 'Editar caja' : 'Nueva caja'" (closed)="open.set(false)">
      <form [formGroup]="form" (ngSubmit)="save()" novalidate>
        <label class="form-label">Descripción *</label>
        <input class="form-control" formControlName="cashDescription" maxlength="50"
               [class.is-invalid]="form.controls.cashDescription.invalid && form.controls.cashDescription.touched" />
        <app-field-error [control]="form.controls.cashDescription" />
        <div class="form-check form-switch mt-3">
          <input class="form-check-input" type="checkbox" id="cashActive" formControlName="active" />
          <label class="form-check-label" for="cashActive">Activa</label>
        </div>
        <div class="text-end mt-3"><button class="btn btn-primary" type="submit">Guardar</button></div>
      </form>
    </app-modal>`,
})
export class AdminCashesComponent implements OnInit {
  private api = inject(CashesApi);
  private toast = inject(ToastService);
  private fb = inject(FormBuilder);
  readonly cashes = signal<Cash[]>([]);
  readonly open = signal(false);
  readonly editing = signal<Cash | null>(null);
  form = this.fb.nonNullable.group({ cashDescription: ['', [AppValidators.requiredTrim, Validators.maxLength(50)]], active: [true] });

  ngOnInit(): void { this.load(); }
  load(): void { this.api.list().subscribe(c => this.cashes.set(c)); }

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

  remove(c: Cash): void {
    if (!confirm(`¿Eliminar ${c.cashDescription}?`)) return;
    this.api.delete(c.cashId).subscribe(() => { this.toast.success('Caja eliminada.'); this.load(); });
  }
}

// ======================= Servicios =======================
@Component({
  selector: 'app-admin-services',
  standalone: false,
  template: `
    <div class="d-flex justify-content-between align-items-center mb-3">
      <h1 class="h4 mb-0"><i class="bi bi-router me-2"></i>Servicios de internet</h1>
      <button class="btn btn-primary" (click)="openForm(null)"><i class="bi bi-plus-lg me-1"></i>Nuevo servicio</button>
    </div>
    <div class="row g-3">
      @for (s of services(); track s.serviceId) {
        <div class="col-md-6 col-xl-4">
          <div class="card border-0 shadow-sm h-100">
            <div class="card-body">
              <div class="d-flex justify-content-between">
                <h5 class="card-title mb-1">{{ s.serviceName }}</h5>
                <app-status-badge [status]="s.active ? 'ACT' : 'INA'" [label]="s.active ? 'Activo' : 'Inactivo'" />
              </div>
              <p class="text-muted small">{{ s.serviceDescription }}</p>
              <div class="d-flex gap-3 mb-2">
                <span><i class="bi bi-speedometer me-1 text-primary"></i>{{ s.speedMbps }} Mbps</span>
                <span class="fw-bold">{{ s.price | currency: 'USD' }}</span>
              </div>
              <div class="small"><span class="text-muted">Equipos:</span>
                @for (d of s.devices; track d.deviceId) { <span class="badge text-bg-light border ms-1">{{ d.deviceName }}</span> } @empty { — }
              </div>
            </div>
            <div class="card-footer bg-white border-0 text-end">
              <button class="btn btn-sm btn-outline-primary me-1" (click)="openForm(s)"><i class="bi bi-pencil"></i> Editar</button>
              <button class="btn btn-sm btn-outline-danger" (click)="remove(s)"><i class="bi bi-trash"></i></button>
            </div>
          </div>
        </div>
      }
    </div>
    <app-modal [open]="open()" [title]="editing() ? 'Editar servicio' : 'Nuevo servicio'" size="lg" (closed)="open.set(false)">
      <form [formGroup]="form" (ngSubmit)="save()" novalidate>
        <div class="row g-3">
          <div class="col-md-8"><label class="form-label">Nombre *</label>
            <input class="form-control" formControlName="serviceName" maxlength="100" [class.is-invalid]="bad('serviceName')" />
            <app-field-error [control]="form.controls.serviceName" /></div>
          <div class="col-md-4 d-flex align-items-end">
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="svcActive" formControlName="active" />
              <label class="form-check-label" for="svcActive">Activo</label></div></div>
          <div class="col-12"><label class="form-label">Descripción *</label>
            <input class="form-control" formControlName="serviceDescription" maxlength="150" [class.is-invalid]="bad('serviceDescription')" />
            <app-field-error [control]="form.controls.serviceDescription" /></div>
          <div class="col-md-6"><label class="form-label">Velocidad (Mbps) *</label>
            <input class="form-control" type="number" min="1" formControlName="speedMbps" [class.is-invalid]="bad('speedMbps')" />
            <app-field-error [control]="form.controls.speedMbps" /></div>
          <div class="col-md-6"><label class="form-label">Precio (USD) *</label>
            <input class="form-control" type="number" min="0.01" step="0.01" formControlName="price" [class.is-invalid]="bad('price')" />
            <app-field-error [control]="form.controls.price" /></div>
          <div class="col-12"><label class="form-label">Equipos (separados por coma)</label>
            <input class="form-control" formControlName="devices" placeholder="Router WiFi 6, ONT GPON" /></div>
        </div>
        <div class="text-end mt-3"><button class="btn btn-primary" type="submit">Guardar</button></div>
      </form>
    </app-modal>`,
})
export class AdminServicesComponent implements OnInit {
  private api = inject(ServicesApi);
  private toast = inject(ToastService);
  private fb = inject(FormBuilder);
  readonly services = signal<InternetService[]>([]);
  readonly open = signal(false);
  readonly editing = signal<InternetService | null>(null);
  form = this.fb.nonNullable.group({
    serviceName: ['', [AppValidators.requiredTrim, Validators.maxLength(100)]],
    serviceDescription: ['', [AppValidators.requiredTrim, Validators.maxLength(150)]],
    speedMbps: [100, [Validators.required, Validators.min(1), Validators.max(100000)]],
    price: [20, [Validators.required, Validators.min(0.01)]],
    active: [true],
    devices: [''],
  });

  ngOnInit(): void { this.load(); }
  load(): void { this.api.list().subscribe(s => this.services.set(s)); }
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

  remove(s: InternetService): void {
    if (!confirm(`¿Eliminar ${s.serviceName}?`)) return;
    this.api.delete(s.serviceId).subscribe(() => { this.toast.success('Servicio eliminado.'); this.load(); });
  }
}

// ======================= Catálogos =======================
@Component({
  selector: 'app-admin-catalogs',
  standalone: false,
  template: `
    <h1 class="h4 mb-3"><i class="bi bi-journal-text me-2"></i>Catálogos</h1>
    <div class="row g-4">
      <div class="col-lg-6">
        <div class="card border-0 shadow-sm">
          <div class="card-header bg-white fw-semibold">Formas de pago</div>
          <div class="card-body">
            <form class="input-group mb-3" [formGroup]="methodForm" (ngSubmit)="addMethod()">
              <input class="form-control" formControlName="description" maxlength="50" placeholder="Nueva forma de pago" />
              <button class="btn btn-primary" type="submit" [disabled]="methodForm.invalid">Agregar</button>
            </form>
            <ul class="list-group">
              @for (m of methods(); track m.methodPaymentId) {
                <li class="list-group-item d-flex justify-content-between align-items-center">
                  <span>{{ m.description }}</span>
                  <span>
                    <button class="btn btn-sm btn-outline-primary me-1" (click)="renameMethod(m)"><i class="bi bi-pencil"></i></button>
                    <button class="btn btn-sm btn-outline-danger" (click)="removeMethod(m)"><i class="bi bi-trash"></i></button>
                  </span>
                </li>
              }
            </ul>
          </div>
        </div>
      </div>
      <div class="col-lg-6">
        <div class="card border-0 shadow-sm">
          <div class="card-header bg-white fw-semibold">Tipos de atención (prefijo del turno)</div>
          <div class="card-body">
            <form class="row g-2 mb-3" [formGroup]="typeForm" (ngSubmit)="addType()">
              <div class="col-3"><input class="form-control text-uppercase" formControlName="code" maxlength="2" placeholder="XX" /></div>
              <div class="col-6"><input class="form-control" formControlName="description" maxlength="100" placeholder="Descripción" /></div>
              <div class="col-3"><button class="btn btn-primary w-100" type="submit" [disabled]="typeForm.invalid">Agregar</button></div>
              <div class="col-12"><app-field-error [control]="typeForm.controls.code" /></div>
            </form>
            <ul class="list-group">
              @for (t of types(); track t.id) {
                <li class="list-group-item d-flex justify-content-between align-items-center">
                  <span><span class="badge text-bg-dark me-2">{{ t.id }}</span>{{ t.description }}</span>
                  <span>
                    <button class="btn btn-sm btn-outline-primary me-1" (click)="renameType(t)"><i class="bi bi-pencil"></i></button>
                    <button class="btn btn-sm btn-outline-danger" (click)="removeType(t)"><i class="bi bi-trash"></i></button>
                  </span>
                </li>
              }
            </ul>
          </div>
        </div>
      </div>
    </div>`,
})
export class AdminCatalogsComponent implements OnInit {
  private api = inject(CatalogsApi);
  private toast = inject(ToastService);
  private fb = inject(FormBuilder);
  readonly methods = signal<MethodPayment[]>([]);
  readonly types = signal<CatalogItem[]>([]);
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

  renameMethod(m: MethodPayment): void {
    const description = prompt('Nueva descripción', m.description)?.trim();
    if (!description || description === m.description) return;
    this.api.updateMethodPayment(m.methodPaymentId, description).subscribe(() => { this.toast.success('Actualizado.'); this.loadMethods(); });
  }

  removeMethod(m: MethodPayment): void {
    if (!confirm(`¿Eliminar ${m.description}?`)) return;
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

  renameType(t: CatalogItem): void {
    const description = prompt('Nueva descripción', t.description)?.trim();
    if (!description || description === t.description) return;
    this.api.updateAttentionType(t.id, description).subscribe(() => { this.toast.success('Actualizado.'); this.loadTypes(); });
  }

  removeType(t: CatalogItem): void {
    if (!confirm(`¿Eliminar el tipo ${t.id}?`)) return;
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
