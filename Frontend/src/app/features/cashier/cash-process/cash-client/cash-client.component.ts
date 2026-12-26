import { HttpErrorResponse } from '@angular/common/http';
import { Component, ViewChild, computed, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ClientRequest } from '../../../../core/models/models';
import { FieldErrorComponent } from '../../../../shared/components/field-error/field-error.component';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { StatusBadgeComponent } from '../../../../shared/components/status-badge/status-badge.component';
import { applyServerErrors } from '../../../../shared/utils/form-errors';
import { AppValidators } from '../../../../shared/validators/app-validators';
import { ClientFormComponent } from '../../client-form/client-form.component';
import { CashDeskFacade } from '../cash-desk.facade';

/** Cliente del turno: búsqueda por identificación, registro si no existe y ficha del cliente seleccionado. */
@Component({
  selector: 'app-cash-client',
  templateUrl: './cash-client.component.html',
  imports: [ReactiveFormsModule, FieldErrorComponent, IconComponent, StatusBadgeComponent, ClientFormComponent],
})
export class CashClientComponent {
  protected readonly desk = inject(CashDeskFacade);
  @ViewChild(ClientFormComponent) clientForm?: ClientFormComponent;

  readonly searchForm = inject(FormBuilder).nonNullable.group({ identification: ['', [Validators.required, AppValidators.identification]] });
  readonly initials = computed(() => {
    const c = this.desk.client();
    return c ? `${c.name[0] ?? ''}${c.lastName[0] ?? ''}`.toUpperCase() : '';
  });

  search(): void {
    this.searchForm.markAllAsTouched();
    if (this.searchForm.invalid) return;
    this.desk.findClient(this.searchForm.getRawValue().identification);
  }

  register(body: ClientRequest): void {
    this.desk.registerClient(body, (e: HttpErrorResponse) => { if (this.clientForm) applyServerErrors(this.clientForm.form, e); });
  }

  change(): void {
    this.desk.clearClient();
    this.searchForm.reset();
  }
}
