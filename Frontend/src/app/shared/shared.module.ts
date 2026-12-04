import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import {
  BulkUploadComponent, FieldErrorComponent, ModalComponent, StatusBadgeComponent, UserFormComponent,
} from './components/shared-components';

const COMPONENTS = [FieldErrorComponent, ModalComponent, StatusBadgeComponent, BulkUploadComponent, UserFormComponent];

/** Componentes, directivas y módulos reutilizados por todos los módulos de funcionalidad. */
@NgModule({
  declarations: COMPONENTS,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, RouterModule],
  exports: [CommonModule, ReactiveFormsModule, FormsModule, RouterModule, ...COMPONENTS],
})
export class SharedModule {}
