import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import {
  BulkUploadComponent, FieldErrorComponent, ModalComponent, PaginatorComponent, StatusBadgeComponent, UserFormComponent,
} from './components/shared-components';
import {
  ColumnChartComponent, ConfirmDialogComponent, DonutChartComponent, EmptyStateComponent, HBarChartComponent, IconComponent,
  KpiComponent, LogoComponent, SkeletonComponent,
} from './components/ui-components';

const COMPONENTS = [
  FieldErrorComponent, ModalComponent, StatusBadgeComponent, BulkUploadComponent, UserFormComponent, PaginatorComponent,
  LogoComponent, IconComponent, KpiComponent, SkeletonComponent, EmptyStateComponent, ConfirmDialogComponent,
  HBarChartComponent, DonutChartComponent, ColumnChartComponent,
];

/** Sistema de diseño: componentes y módulos reutilizados por todos los módulos de funcionalidad. */
@NgModule({
  declarations: COMPONENTS,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, RouterModule],
  exports: [CommonModule, ReactiveFormsModule, FormsModule, RouterModule, ...COMPONENTS],
})
export class SharedModule {}
