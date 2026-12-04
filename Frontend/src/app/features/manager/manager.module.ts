import { HttpErrorResponse } from '@angular/common/http';
import { Component, NgModule, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { RouterModule, Routes } from '@angular/router';
import { Cash, CatalogItem, ROLE_IDS, Turn, User } from '../../core/models/models';
import { CashesApi, CatalogsApi, TurnsApi, UsersApi } from '../../core/services/api.services';
import { ToastService } from '../../core/services/core.services';
import { UserFormComponent, applyServerErrors } from '../../shared/components/shared-components';
import { SharedModule } from '../../shared/shared.module';

function today(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// ======================= Asignación de cajeros a cajas =======================
@Component({
  selector: 'app-manager-cashes',
  standalone: false,
  template: `
    <h1 class="h4 mb-1"><i class="bi bi-person-badge me-2"></i>Asignación de cajeros a cajas</h1>
    <p class="text-muted small">Cada caja admite un máximo de 2 cajeros; solo uno puede operarla a la vez.</p>
    <div class="row g-3">
      @for (c of cashes(); track c.cashId) {
        <div class="col-md-6 col-xl-4">
          <div class="card border-0 shadow-sm h-100">
            <div class="card-header bg-white d-flex justify-content-between align-items-center">
              <span class="fw-semibold">{{ c.cashDescription }}</span>
              <span class="badge" [ngClass]="c.users.length >= 2 ? 'text-bg-secondary' : 'text-bg-success'">{{ c.users.length }}/2</span>
            </div>
            <div class="card-body">
              @if (!c.active) { <div class="alert alert-secondary py-1 small">Caja inactiva</div> }
              @if (c.sessionUsername) { <div class="small mb-2"><i class="bi bi-circle-fill text-success me-1"></i>En uso por <strong>{{ c.sessionUsername }}</strong></div> }
              <ul class="list-group list-group-flush mb-3">
                @for (u of c.users; track u.userId) {
                  <li class="list-group-item d-flex justify-content-between align-items-center px-0">
                    <span><i class="bi bi-person me-1"></i>{{ u.fullName }} <span class="text-muted small">({{ u.username }})</span></span>
                    <button class="btn btn-sm btn-outline-danger" title="Quitar" (click)="unassign(c, u.userId)"><i class="bi bi-x-lg"></i></button>
                  </li>
                } @empty { <li class="list-group-item px-0 text-muted small">Sin cajeros asignados</li> }
              </ul>
              @if (c.active && c.users.length < 2) {
                <div class="input-group input-group-sm">
                  <select class="form-select" #sel (change)="0">
                    <option value="">Seleccione un cajero…</option>
                    @for (u of available(c); track u.userId) { <option [value]="u.userId">{{ u.fullName }} ({{ u.username }})</option> }
                  </select>
                  <button class="btn btn-primary" [disabled]="!sel.value" (click)="assign(c, +sel.value); sel.value = ''">Asignar</button>
                </div>
              }
            </div>
          </div>
        </div>
      } @empty { <p class="text-muted">No hay cajas registradas.</p> }
    </div>`,
})
export class ManagerCashesComponent implements OnInit {
  private cashesApi = inject(CashesApi);
  private usersApi = inject(UsersApi);
  private toast = inject(ToastService);
  readonly cashes = signal<Cash[]>([]);
  readonly cashiers = signal<User[]>([]);

  ngOnInit(): void {
    this.load();
    this.usersApi.list({ rolId: ROLE_IDS.cashier, statusId: 'ACT' }).subscribe(u => this.cashiers.set(u));
  }

  load(): void { this.cashesApi.list().subscribe(c => this.cashes.set(c)); }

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

  unassign(c: Cash, userId: number): void {
    if (!confirm('¿Quitar al cajero de la caja?')) return;
    this.cashesApi.unassign(c.cashId, userId).subscribe(() => { this.toast.success('Cajero desasignado.'); this.load(); });
  }
}

// ======================= Asignación de turnos =======================
@Component({
  selector: 'app-manager-turns',
  standalone: false,
  template: `
    <h1 class="h4 mb-3"><i class="bi bi-ticket-perforated me-2"></i>Asignación de turnos</h1>
    <div class="row g-4">
      <div class="col-lg-4">
        <div class="card border-0 shadow-sm">
          <div class="card-header bg-white fw-semibold">Nuevo turno</div>
          <div class="card-body">
            <form [formGroup]="form" (ngSubmit)="create()" novalidate>
              <div class="mb-3">
                <label class="form-label">Caja *</label>
                <select class="form-select" formControlName="cashId" [class.is-invalid]="form.controls.cashId.invalid && form.controls.cashId.touched">
                  <option [ngValue]="null">Seleccione…</option>
                  @for (c of activeCashes(); track c.cashId) { <option [ngValue]="c.cashId">{{ c.cashDescription }} ({{ c.users.length }} cajero/s)</option> }
                </select>
                <app-field-error [control]="form.controls.cashId" />
              </div>
              <div class="mb-3">
                <label class="form-label">Tipo de atención *</label>
                <select class="form-select" formControlName="attentionTypeId" [class.is-invalid]="form.controls.attentionTypeId.invalid && form.controls.attentionTypeId.touched">
                  <option [ngValue]="null">Seleccione…</option>
                  @for (t of types(); track t.id) { <option [ngValue]="t.id">{{ t.id }} – {{ t.description }}</option> }
                </select>
                <app-field-error [control]="form.controls.attentionTypeId" />
              </div>
              <button class="btn btn-primary w-100" type="submit"><i class="bi bi-plus-circle me-1"></i>Generar turno</button>
            </form>
            @if (last(); as t) {
              <div class="turn-ticket text-center mt-4 p-3 rounded-3">
                <div class="small text-muted">Turno generado</div>
                <div class="display-5 fw-bold">{{ t.description }}</div>
                <div>{{ t.attentionTypeDescription }} · {{ t.cashDescription }}</div>
              </div>
            }
          </div>
        </div>
      </div>
      <div class="col-lg-8">
        <div class="card border-0 shadow-sm">
          <div class="card-header bg-white">
            <form class="row g-2 align-items-end" [formGroup]="filter" (ngSubmit)="load()">
              <div class="col-sm-3"><label class="form-label small mb-0">Fecha</label><input type="date" class="form-control form-control-sm" formControlName="date" /></div>
              <div class="col-sm-3"><label class="form-label small mb-0">Caja</label>
                <select class="form-select form-select-sm" formControlName="cashId"><option [ngValue]="null">Todas</option>
                  @for (c of cashes(); track c.cashId) { <option [ngValue]="c.cashId">{{ c.cashDescription }}</option> }</select></div>
              <div class="col-sm-3"><label class="form-label small mb-0">Estado</label>
                <select class="form-select form-select-sm" formControlName="statusId"><option [ngValue]="null">Todos</option>
                  @for (s of statuses(); track s.id) { <option [ngValue]="s.id">{{ s.description }}</option> }</select></div>
              <div class="col-sm-3">
                <div class="form-check small"><input class="form-check-input" type="checkbox" id="mine" formControlName="onlyMine" /><label class="form-check-label" for="mine">Solo asignados por mí</label></div>
                <button class="btn btn-sm btn-outline-primary w-100" type="submit"><i class="bi bi-search"></i> Buscar</button>
              </div>
            </form>
          </div>
          <div class="table-responsive">
            <table class="table table-hover align-middle mb-0">
              <thead class="table-light"><tr><th>Turno</th><th>Tipo</th><th>Caja</th><th>Estado</th><th>Cajero</th><th>Asignado por</th><th class="text-end">Acciones</th></tr></thead>
              <tbody>
                @for (t of turns(); track t.turnId) {
                  <tr>
                    <td class="fw-bold">{{ t.description }}</td><td class="small">{{ t.attentionTypeDescription }}</td><td>{{ t.cashDescription }}</td>
                    <td><app-status-badge [status]="t.statusId" [label]="t.statusDescription" /></td>
                    <td>{{ t.cashierUsername ?? '—' }}</td><td class="small">{{ t.gestorUsername }}</td>
                    <td class="text-end text-nowrap">
                      @if (t.statusId === 'PEN') {
                        <select class="form-select form-select-sm d-inline-block w-auto me-1" title="Reasignar caja" [ngModel]="t.cashId" (ngModelChange)="reassign(t, $event)">
                          @for (c of activeCashes(); track c.cashId) { <option [ngValue]="c.cashId">{{ c.cashDescription }}</option> }
                        </select>
                        <button class="btn btn-sm btn-outline-danger" title="Eliminar" (click)="remove(t)"><i class="bi bi-trash"></i></button>
                      }
                    </td>
                  </tr>
                } @empty { <tr><td colspan="7" class="text-center text-muted py-4">No hay turnos para el filtro.</td></tr> }
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>`,
})
export class ManagerTurnsComponent implements OnInit {
  private turnsApi = inject(TurnsApi);
  private cashesApi = inject(CashesApi);
  private catalogs = inject(CatalogsApi);
  private toast = inject(ToastService);
  private fb = inject(FormBuilder);

  readonly cashes = signal<Cash[]>([]);
  readonly activeCashes = computed(() => this.cashes().filter(c => c.active && c.users.length > 0));
  readonly types = signal<CatalogItem[]>([]);
  readonly statuses = signal<CatalogItem[]>([]);
  readonly turns = signal<Turn[]>([]);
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
    this.turnsApi.list({ date: f.date, cashId: f.cashId, statusId: f.statusId, onlyMine: !!f.onlyMine }).subscribe(t => this.turns.set(t));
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

  remove(t: Turn): void {
    if (!confirm(`¿Eliminar el turno ${t.description}?`)) return;
    this.turnsApi.delete(t.turnId).subscribe(() => { this.toast.success('Turno eliminado.'); this.load(); });
  }
}

// ======================= Usuarios (gestor) =======================
@Component({
  selector: 'app-manager-users',
  standalone: false,
  template: `
    <h1 class="h4 mb-1"><i class="bi bi-person-plus me-2"></i>Registro de usuarios</h1>
    <p class="text-muted small">Los usuarios registrados por un gestor quedan pendientes hasta que un administrador los apruebe.</p>
    <div class="row g-4">
      <div class="col-xl-7">
        <div class="card border-0 shadow-sm">
          <div class="card-header bg-white fw-semibold">Nuevo gestor o cajero</div>
          <div class="card-body"><app-user-form [user]="null" [busy]="busy()" (saved)="save($event)" (cancelled)="reset()" /></div>
        </div>
      </div>
      <div class="col-xl-5">
        <div class="card border-0 shadow-sm">
          <div class="card-header bg-white fw-semibold d-flex justify-content-between">
            <span>Mis usuarios pendientes de aprobación</span><span class="badge text-bg-warning">{{ pending().length }}</span>
          </div>
          <ul class="list-group list-group-flush">
            @for (u of pending(); track u.userId) {
              <li class="list-group-item">
                <div class="fw-semibold">{{ u.fullName }}</div>
                <div class="small text-muted">{{ u.username }} · {{ u.rolName }} · {{ u.creationDate | date: 'short' }}</div>
              </li>
            } @empty { <li class="list-group-item text-muted">No tiene usuarios pendientes.</li> }
          </ul>
        </div>
      </div>
      <div class="col-12">
        <app-bulk-upload title="Carga masiva de gestores y cajeros (quedarán pendientes de aprobación)"
          [columns]="['username', 'fullname', 'email', 'password', 'rol']"
          [sample]="['cajero0001', 'Nombre Apellido', 'cajero@correo.com', 'Clave2025X', 'CAJERO']"
          [uploader]="bulkUpload" (uploaded)="loadPending()" />
      </div>
    </div>`,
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
  { path: 'users', component: ManagerUsersComponent, title: 'Usuarios' },
];

@NgModule({
  declarations: [ManagerCashesComponent, ManagerTurnsComponent, ManagerUsersComponent],
  imports: [SharedModule, RouterModule.forChild(routes)],
})
export class ManagerModule {}
