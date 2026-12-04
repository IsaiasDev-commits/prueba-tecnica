import { HttpErrorResponse } from '@angular/common/http';
import { Component, NgModule, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { RouterModule, Routes } from '@angular/router';
import { Cash, CatalogItem, ROLE_IDS, Turn, User } from '../../core/models/models';
import { CashesApi, CatalogsApi, TurnsApi, UsersApi } from '../../core/services/api.services';
import { ToastService } from '../../core/services/core.services';
import { UserFormComponent, applyServerErrors, pageOf } from '../../shared/components/shared-components';
import { ConfirmService } from '../../shared/components/ui-components';
import { SharedModule } from '../../shared/shared.module';

function today(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]!.toUpperCase()).join('');
}

// ======================= Asignación de cajeros a cajas =======================
@Component({
  selector: 'app-manager-cashes',
  standalone: false,
  template: `
    <header class="page-header">
      <div>
        <div class="eyebrow">Gestión</div>
        <h1 class="page-title">Asignación de cajas</h1>
        <p class="page-subtitle">Cada caja admite un máximo de 2 cajeros asignados; solo uno puede operarla a la vez.</p>
      </div>
    </header>

    <div class="kpi-grid">
      <app-kpi tone="blue" label="Cajas activas" [value]="summary().active" />
      <app-kpi tone="green" label="Con cupo disponible" [value]="summary().withSlots" hint="Menos de 2 cajeros" />
      <app-kpi tone="amber" label="Sin cajeros asignados" [value]="summary().empty" hint="No pueden recibir turnos" />
      <app-kpi tone="teal" label="En operación" [value]="summary().operating" />
    </div>

    <section class="panel">
      @if (!loaded()) { <app-skeleton [rows]="6" /> } @else {
        <div class="table-responsive">
          <table class="table data-table table-stack">
            <thead><tr><th>Caja</th><th>Capacidad</th><th>Cajeros asignados</th><th style="min-width: 300px">Asignar cajero</th></tr></thead>
            <tbody>
              @for (c of cashes(); track c.cashId) {
                <tr class="cash-row">
                  <td data-label="Caja">
                    <span class="fw-semibold d-block">{{ c.cashDescription }}</span>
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
                    <div class="d-grid gap-1">
                      @for (u of c.users; track u.userId) {
                        <div class="d-flex align-items-center justify-content-between gap-2">
                          <span class="person-chip" [class.is-operating]="u.userId === c.sessionUserId">
                            <span class="avatar" aria-hidden="true">{{ ini(u.fullName) }}</span>{{ u.fullName }}
                            <span class="text-muted-2">({{ u.username }})</span>
                            @if (u.userId === c.sessionUserId) { <span class="small fw-semibold" style="color: #0F766E">· Operando</span> }
                          </span>
                          <button class="btn btn-sm btn-ghost-danger" (click)="unassign(c, u.userId, u.fullName)">Quitar</button>
                        </div>
                      } @empty { <span class="text-muted-2">Sin cajeros asignados</span> }
                    </div>
                  </td>
                  <td data-label="Asignar cajero">
                    @if (c.active && c.users.length < 2) {
                      <div class="input-group input-group-sm">
                        <select class="form-select" #sel (change)="0" [attr.aria-label]="'Cajero para ' + c.cashDescription">
                          <option value="">Seleccione un cajero…</option>
                          @for (u of available(c); track u.userId) { <option [value]="u.userId">{{ u.fullName }} ({{ u.username }})</option> }
                        </select>
                        <button class="btn btn-primary" [disabled]="!sel.value" (click)="assign(c, +sel.value); sel.value = ''">Asignar</button>
                      </div>
                    } @else {
                      <span class="text-muted-2 small">{{ c.active ? 'Sin cupos disponibles' : 'Caja inactiva' }}</span>
                    }
                  </td>
                </tr>
              } @empty { <tr class="empty-row"><td colspan="4"><app-empty-state title="Sin cajas" message="No hay cajas registradas." /></td></tr> }
            </tbody>
          </table>
        </div>
      }
    </section>`,
})
export class ManagerCashesComponent implements OnInit {
  private cashesApi = inject(CashesApi);
  private usersApi = inject(UsersApi);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  readonly cashes = signal<Cash[]>([]);
  readonly cashiers = signal<User[]>([]);
  readonly loaded = signal(false);

  readonly summary = computed(() => {
    const active = this.cashes().filter(c => c.active);
    return {
      active: active.length,
      withSlots: active.filter(c => c.users.length < 2).length,
      empty: active.filter(c => c.users.length === 0).length,
      operating: active.filter(c => c.sessionUsername).length,
    };
  });

  ngOnInit(): void {
    this.load();
    this.usersApi.list({ rolId: ROLE_IDS.cashier, statusId: 'ACT' }).subscribe(u => this.cashiers.set(u));
  }

  load(): void { this.cashesApi.list().subscribe(c => { this.cashes.set(c); this.loaded.set(true); }); }
  ini(name: string): string { return initials(name); }

  available(c: Cash): User[] {
    const assigned = new Set(c.users.map(u => u.userId));
    return this.cashiers().filter(u => !assigned.has(u.userId));
  }

  assign(c: Cash, userId: number): void {
    if (!userId) return;
    this.cashesApi.assign(c.cashId, userId).subscribe({
      next: () => { this.toast.success('Cajero asignado.'); this.load(); },
      error: () => this.load(),
    });
  }

  async unassign(c: Cash, userId: number, name: string): Promise<void> {
    if (!(await this.confirm.ask({ title: 'Quitar cajero', message: `${name} dejará de estar asignado a ${c.cashDescription}.`, confirmText: 'Quitar', tone: 'warning' }))) return;
    this.cashesApi.unassign(c.cashId, userId).subscribe(() => { this.toast.success('Cajero desasignado.'); this.load(); });
  }
}

// ======================= Asignación de turnos =======================
@Component({
  selector: 'app-manager-turns',
  standalone: false,
  template: `
    <header class="page-header">
      <div>
        <div class="eyebrow">Gestión</div>
        <h1 class="page-title">Turnos</h1>
        <p class="page-subtitle">Asignación de turnos por caja. El código se genera según el tipo de atención (AC0001, PS0001…).</p>
      </div>
    </header>
    <div class="row g-3">
      <div class="col-xxl-3 col-xl-4">
        <section class="panel">
          <div class="panel-header"><h2 class="panel-title">Generar turno</h2></div>
          <div class="panel-body">
            <form [formGroup]="form" (ngSubmit)="create()" novalidate>
              <div class="mb-3">
                <label class="form-label" for="t-cash">Caja<span class="req">*</span></label>
                <select id="t-cash" class="form-select" formControlName="cashId" aria-describedby="t-cash-help"
                        [class.is-invalid]="form.controls.cashId.invalid && form.controls.cashId.touched">
                  <option [ngValue]="null">Seleccione…</option>
                  @for (c of activeCashes(); track c.cashId) { <option [ngValue]="c.cashId">{{ c.cashDescription }} ({{ c.users.length }} cajero/s)</option> }
                </select>
                <div class="form-text" id="t-cash-help">Solo cajas activas con cajeros asignados.</div>
                <app-field-error [control]="form.controls.cashId" />
              </div>
              <div class="mb-3">
                <label class="form-label" for="t-type">Tipo de atención<span class="req">*</span></label>
                <select id="t-type" class="form-select" formControlName="attentionTypeId" [class.is-invalid]="form.controls.attentionTypeId.invalid && form.controls.attentionTypeId.touched">
                  <option [ngValue]="null">Seleccione…</option>
                  @for (t of types(); track t.id) { <option [ngValue]="t.id">{{ t.id }} – {{ t.description }}</option> }
                </select>
                <app-field-error [control]="form.controls.attentionTypeId" />
              </div>
              <button class="btn btn-primary w-100" type="submit">Generar turno</button>
            </form>
            @if (last(); as t) {
              <div class="ticket mt-3 fade-in" role="status" aria-live="polite">
                <div class="d-flex justify-content-between align-items-start">
                  <span class="small text-muted-2">Turno generado</span>
                  <span class="small text-muted-2">{{ t.date | date: 'shortTime' }}</span>
                </div>
                <div class="ticket-code">{{ t.description }}</div>
                <div class="small fw-medium">{{ t.attentionTypeDescription }}</div>
                <div class="small text-muted-2">{{ t.cashDescription }}</div>
              </div>
            }
          </div>
        </section>
      </div>
      <div class="col-xxl-9 col-xl-8">
        <section class="panel">
          <form class="toolbar" [formGroup]="filter" (ngSubmit)="page.set(1); load()">
            <div><label class="form-label" for="f-date">Fecha</label><input id="f-date" type="date" class="form-control form-control-sm" formControlName="date" /></div>
            <div><label class="form-label" for="f-cash">Caja</label>
              <select id="f-cash" class="form-select form-select-sm" formControlName="cashId"><option [ngValue]="null">Todas</option>
                @for (c of cashes(); track c.cashId) { <option [ngValue]="c.cashId">{{ c.cashDescription }}</option> }</select></div>
            <div><label class="form-label" for="f-status">Estado</label>
              <select id="f-status" class="form-select form-select-sm" formControlName="statusId"><option [ngValue]="null">Todos</option>
                @for (s of statuses(); track s.id) { <option [ngValue]="s.id">{{ s.description }}</option> }</select></div>
            <div class="form-check align-self-center mb-0 mt-3">
              <input class="form-check-input" type="checkbox" id="mine" formControlName="onlyMine" />
              <label class="form-check-label small" for="mine">Solo asignados por mí</label>
            </div>
            <button class="btn btn-sm btn-outline-primary" type="submit">Buscar</button>
            <span class="ms-auto small text-muted-2 align-self-center">{{ turns().length }} turnos</span>
          </form>
          @if (!loaded()) { <app-skeleton [rows]="8" /> } @else {
            <div class="table-responsive">
              <table class="table table-hover data-table table-nowrap table-stack">
                <thead><tr><th>Turno</th><th>Tipo de atención</th><th>Caja</th><th>Estado</th><th>Cajero</th><th>Asignado por</th><th class="col-actions">Acciones</th></tr></thead>
                <tbody>
                  @for (t of pagedTurns(); track t.turnId) {
                    <tr>
                      <td data-label="Turno"><span class="turn-code-badge">{{ t.description }}</span></td>
                      <td data-label="Tipo de atención">{{ t.attentionTypeDescription }}</td>
                      <td data-label="Caja">{{ t.cashDescription }}</td>
                      <td data-label="Estado"><app-status-badge [status]="t.statusId" [label]="t.statusDescription" /></td>
                      <td data-label="Cajero">{{ t.cashierUsername ?? '—' }}</td>
                      <td data-label="Asignado por">{{ t.gestorUsername }}</td>
                      <td class="col-actions">
                        @if (t.statusId === 'PEN') {
                          <div class="table-actions">
                            <select class="form-select form-select-sm" style="width: 170px" [ngModel]="t.cashId" (ngModelChange)="reassign(t, $event)"
                                    [attr.aria-label]="'Reasignar caja del turno ' + t.description">
                              @for (c of activeCashes(); track c.cashId) { <option [ngValue]="c.cashId">{{ c.cashDescription }}</option> }
                            </select>
                            <button class="btn btn-sm btn-ghost-danger" (click)="remove(t)">Eliminar</button>
                          </div>
                        }
                      </td>
                    </tr>
                  } @empty { <tr class="empty-row"><td colspan="7"><app-empty-state title="Sin turnos" message="No hay turnos para el filtro seleccionado." /></td></tr> }
                </tbody>
              </table>
            </div>
            <app-paginator [total]="turns().length" [page]="page()" [pageSize]="pageSize" (pageChange)="page.set($event)" />
          }
        </section>
      </div>
    </div>`,
})
export class ManagerTurnsComponent implements OnInit {
  private turnsApi = inject(TurnsApi);
  private cashesApi = inject(CashesApi);
  private catalogs = inject(CatalogsApi);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  private fb = inject(FormBuilder);

  readonly cashes = signal<Cash[]>([]);
  readonly activeCashes = computed(() => this.cashes().filter(c => c.active && c.users.length > 0));
  readonly types = signal<CatalogItem[]>([]);
  readonly statuses = signal<CatalogItem[]>([]);
  readonly turns = signal<Turn[]>([]);
  readonly loaded = signal(false);
  readonly page = signal(1);
  readonly pageSize = 20;
  readonly pagedTurns = computed(() => pageOf(this.turns(), this.page(), this.pageSize));
  readonly last = signal<Turn | null>(null);

  form = this.fb.group({
    cashId: [null as number | null, Validators.required],
    attentionTypeId: [null as string | null, Validators.required],
  });
  filter = this.fb.group({ date: [today()], cashId: [null as number | null], statusId: [null as string | null], onlyMine: [false] });

  ngOnInit(): void {
    this.cashesApi.list().subscribe(c => this.cashes.set(c));
    this.catalogs.attentionTypes().subscribe(t => this.types.set(t));
    this.catalogs.attentionStatuses().subscribe(s => this.statuses.set(s));
    this.load();
  }

  load(): void {
    const f = this.filter.getRawValue();
    this.turnsApi.list({ date: f.date, cashId: f.cashId, statusId: f.statusId, onlyMine: !!f.onlyMine }).subscribe(t => {
      this.turns.set(t);
      this.loaded.set(true);
      this.page.set(Math.min(this.page(), Math.max(1, Math.ceil(t.length / this.pageSize))));
    });
  }

  create(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const { cashId, attentionTypeId } = this.form.getRawValue();
    this.turnsApi.create(cashId!, attentionTypeId!).subscribe(t => {
      this.last.set(t);
      this.toast.success(`Turno ${t.description} asignado a ${t.cashDescription}.`);
      this.load();
    });
  }

  reassign(t: Turn, cashId: number): void {
    if (cashId === t.cashId) return;
    this.turnsApi.update(t.turnId, cashId).subscribe({
      next: () => { this.toast.success('Turno reasignado.'); this.load(); },
      error: () => this.load(),
    });
  }

  async remove(t: Turn): Promise<void> {
    if (!(await this.confirm.ask({ title: 'Eliminar turno', message: `El turno ${t.description} se eliminará de la cola de ${t.cashDescription}.`, confirmText: 'Eliminar', tone: 'danger' }))) return;
    this.turnsApi.delete(t.turnId).subscribe(() => { this.toast.success('Turno eliminado.'); this.load(); });
  }
}

// ======================= Usuarios (gestor) =======================
@Component({
  selector: 'app-manager-users',
  standalone: false,
  template: `
    <header class="page-header">
      <div>
        <div class="eyebrow">Gestión</div>
        <h1 class="page-title">Registro de usuarios</h1>
        <p class="page-subtitle">Los usuarios registrados por un gestor quedan pendientes hasta que un administrador los apruebe.</p>
      </div>
    </header>
    <div class="row g-3">
      <div class="col-xl-7">
        <section class="panel">
          <div class="panel-header"><h2 class="panel-title">Nuevo gestor o cajero</h2></div>
          <div class="panel-body"><app-user-form [user]="null" [busy]="busy()" (saved)="save($event)" (cancelled)="reset()" /></div>
        </section>
      </div>
      <div class="col-xl-5">
        <section class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Pendientes de aprobación</h2><span class="count-badge">{{ pending().length }}</span>
          </div>
          <div class="table-scroll">
            <table class="table data-table table-stack">
              <thead><tr><th>Usuario</th><th>Rol</th><th>Registrado</th><th>Estado</th></tr></thead>
              <tbody>
                @for (u of pending(); track u.userId) {
                  <tr>
                    <td data-label="Usuario"><span class="fw-semibold">{{ u.username }}</span><span class="cell-sub">{{ u.fullName }}</span></td>
                    <td data-label="Rol">{{ u.rolName | titlecase }}</td>
                    <td data-label="Registrado" class="col-date">{{ u.creationDate | date: 'short' }}</td>
                    <td data-label="Estado"><app-status-badge status="PEN" label="Pendiente" /></td>
                  </tr>
                } @empty { <tr class="empty-row"><td colspan="4"><app-empty-state title="Sin pendientes" message="No tiene usuarios esperando aprobación." /></td></tr> }
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
    <app-bulk-upload title="Carga masiva de gestores y cajeros (quedarán pendientes de aprobación)"
      [columns]="['username', 'fullname', 'email', 'password', 'rol']"
      [sample]="['cajero0001', 'Nombre Apellido', 'cajero@correo.com', 'Clave2025X', 'CAJERO']"
      [uploader]="bulkUpload" (uploaded)="loadPending()" />`,
})
export class ManagerUsersComponent implements OnInit {
  private api = inject(UsersApi);
  private toast = inject(ToastService);
  @ViewChild(UserFormComponent) userForm?: UserFormComponent;
  readonly pending = signal<User[]>([]);
  readonly busy = signal(false);
  bulkUpload = (file: File) => this.api.bulk(file);

  ngOnInit(): void { this.loadPending(); }
  loadPending(): void { this.api.pending().subscribe(p => this.pending.set(p)); }
  reset(): void { this.userForm?.ngOnChanges(); }

  save(v: { username: string; fullName: string; email: string; password: string; rolId: number }): void {
    this.busy.set(true);
    this.api.create(v).subscribe({
      next: u => {
        this.busy.set(false);
        this.toast.success(`Usuario ${u.username} registrado. Pendiente de aprobación del administrador.`);
        this.reset();
        this.loadPending();
      },
      error: (e: HttpErrorResponse) => {
        this.busy.set(false);
        if (this.userForm) applyServerErrors(this.userForm.form, e);
      },
    });
  }
}

const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'turns' },
  { path: 'cashes', component: ManagerCashesComponent, title: 'Asignación de cajas' },
  { path: 'turns', component: ManagerTurnsComponent, title: 'Turnos' },
  { path: 'users', component: ManagerUsersComponent, title: 'Registro de usuarios' },
];

@NgModule({
  declarations: [ManagerCashesComponent, ManagerTurnsComponent, ManagerUsersComponent],
  imports: [SharedModule, RouterModule.forChild(routes)],
})
export class ManagerModule {}
