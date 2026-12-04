import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, ViewChild, inject, signal } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { Client, ClientRequest } from '../../core/models/models';
import { ClientsApi } from '../../core/services/api.services';
import { ToastService } from '../../core/services/core.services';
import { applyServerErrors } from '../../shared/components/shared-components';
import { ClientFormComponent } from './client-form.component';

/** Mantenimiento de clientes (solo cajero): edición, estado, eliminación lógica y carga masiva. */
@Component({
  selector: 'app-clients',
  standalone: false,
  template: `
    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
      <h1 class="h4 mb-0"><i class="bi bi-person-vcard me-2"></i>Clientes</h1>
      <button class="btn btn-primary" (click)="openForm(null)"><i class="bi bi-person-plus me-1"></i>Nuevo cliente</button>
    </div>
    <div class="card border-0 shadow-sm mb-3">
      <div class="card-body">
        <form class="row g-2 align-items-end" [formGroup]="filter" (ngSubmit)="load()">
          <div class="col-md-6"><label class="form-label small mb-0">Buscar</label>
            <input class="form-control form-control-sm" formControlName="search" placeholder="Identificación, nombres, apellidos o correo" /></div>
          <div class="col-md-3"><label class="form-label small mb-0">Estado</label>
            <select class="form-select form-select-sm" formControlName="active">
              <option [ngValue]="null">Todos</option><option [ngValue]="true">Activos</option><option [ngValue]="false">Inactivos</option>
            </select></div>
          <div class="col-md-3"><button class="btn btn-sm btn-outline-primary w-100" type="submit"><i class="bi bi-search me-1"></i>Buscar</button></div>
        </form>
      </div>
    </div>
    <div class="card border-0 shadow-sm mb-4">
      <div class="table-responsive">
        <table class="table table-hover align-middle mb-0">
          <thead class="table-light"><tr><th>Identificación</th><th>Cliente</th><th>Contacto</th><th>Dirección</th><th>Estado</th><th class="text-end">Acciones</th></tr></thead>
          <tbody>
            @for (c of clients(); track c.clientId) {
              <tr>
                <td class="fw-semibold">{{ c.identification }}</td>
                <td>{{ c.name }} {{ c.lastName }}</td>
                <td class="small">{{ c.email }}<br />{{ c.phoneNumber }}</td>
                <td class="small">{{ c.address }}<br /><span class="text-muted">{{ c.referenceAddress }}</span></td>
                <td>
                  <div class="form-check form-switch mb-0">
                    <input class="form-check-input" type="checkbox" [checked]="c.active" (change)="toggle(c)" [id]="'act' + c.clientId" />
                    <label class="form-check-label small" [for]="'act' + c.clientId">{{ c.active ? 'Activo' : 'Inactivo' }}</label>
                  </div>
                </td>
                <td class="text-end text-nowrap">
                  <button class="btn btn-sm btn-outline-primary me-1" (click)="openForm(c)"><i class="bi bi-pencil"></i></button>
                  <button class="btn btn-sm btn-outline-danger" (click)="remove(c)"><i class="bi bi-trash"></i></button>
                </td>
              </tr>
            } @empty { <tr><td colspan="6" class="text-center text-muted py-4">No hay clientes.</td></tr> }
          </tbody>
        </table>
      </div>
    </div>
    <app-bulk-upload title="Carga masiva de clientes (.xlsx / .csv)"
      [columns]="['name', 'lastname', 'identification', 'email', 'phonenumber', 'address', 'referenceaddress']"
      [sample]="['Juan', 'Perez', '0912345678', 'juan@correo.com', '0991234567', 'Av. Principal 123 y Secundaria', 'Frente al parque central']"
      [uploader]="bulkUpload" (uploaded)="load()" />

    <app-modal [open]="open()" [title]="editing() ? 'Editar cliente' : 'Nuevo cliente'" size="lg" (closed)="open.set(false)">
      <app-client-form [client]="editing()" [busy]="busy()" (saved)="save($event)" (cancelled)="open.set(false)" />
    </app-modal>`,
})
export class ClientsComponent implements OnInit {
  private api = inject(ClientsApi);
  private toast = inject(ToastService);
  private fb = inject(FormBuilder);
  @ViewChild(ClientFormComponent) clientForm?: ClientFormComponent;

  readonly clients = signal<Client[]>([]);
  readonly open = signal(false);
  readonly editing = signal<Client | null>(null);
  readonly busy = signal(false);
  filter = this.fb.group({ search: [''], active: [null as boolean | null] });
  bulkUpload = (file: File) => this.api.bulk(file);

  ngOnInit(): void { this.load(); }

  load(): void {
    const f = this.filter.getRawValue();
    this.api.list(f.search, f.active).subscribe(c => this.clients.set(c));
  }

  openForm(c: Client | null): void { this.editing.set(c); this.open.set(true); }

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

  remove(c: Client): void {
    if (!confirm(`¿Eliminar al cliente ${c.name} ${c.lastName}? (eliminación lógica)`)) return;
    this.api.delete(c.clientId).subscribe(() => { this.toast.success('Cliente eliminado.'); this.load(); });
  }
}
