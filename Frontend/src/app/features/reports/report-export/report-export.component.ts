import { Component, inject, signal } from '@angular/core';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { ReportsApi } from '../../../core/api';
import { ExportFormat, ExportReport } from '../../../core/models/models';
import { submission } from '../../../shared/state/submission';
import { saveBlob } from '../../../shared/utils/download';
import { isoDate, today } from '../../../shared/utils/dates';

/** Rango máximo en días: el mismo límite que aplica la API (ReportExportAppService.MaxDays). */
export const MAX_EXPORT_DAYS = 93;

const DAY_MS = 86_400_000;

/** Días del rango, ambos incluidos (fechas AAAA-MM-DD; se comparan en UTC para que el cambio de horario no cuente). */
export function rangeDays(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
}

/** Nombre del archivo: el mismo que propone la API (pagos-20261201-20261215.csv). */
export function exportFileName(report: ExportReport, from: string, to: string, format: ExportFormat): string {
  const compact = (d: string) => d.replaceAll('-', '');
  return `${report === 'payments' ? 'pagos' : 'turnos'}-${compact(from)}-${compact(to)}.${format}`;
}

function validRange(group: AbstractControl): ValidationErrors | null {
  const { from, to } = group.value as { from: string; to: string };
  if (!from || !to) return null;
  const days = rangeDays(from, to);
  if (days < 1) return { range: 'La fecha inicial no puede ser posterior a la final.' };
  return days > MAX_EXPORT_DAYS ? { range: `El rango no puede superar ${MAX_EXPORT_DAYS} días.` } : null;
}

/** Exportación de pagos o turnos de un rango de días a CSV (Excel en español) o XLSX. */
@Component({
  selector: 'app-report-export',
  templateUrl: './report-export.component.html',
  imports: [ReactiveFormsModule],
})
export class ReportExportComponent {
  private readonly api = inject(ReportsApi);
  readonly maxDays = MAX_EXPORT_DAYS;
  readonly form = new FormGroup({
    report: new FormControl<ExportReport>('payments', { nonNullable: true }),
    format: new FormControl<ExportFormat>('xlsx', { nonNullable: true }),
    from: new FormControl(isoDate(new Date(Date.now() - 6 * DAY_MS)), { nonNullable: true, validators: Validators.required }),
    to: new FormControl(today(), { nonNullable: true, validators: Validators.required }),
  }, { validators: validRange });
  readonly exporting = submission();
  /** Último archivo descargado, anunciado a lectores de pantalla. */
  readonly downloaded = signal<string | null>(null);

  submit(): void {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    const { report, format, from, to } = this.form.getRawValue();
    const name = exportFileName(report, from, to, format);
    this.downloaded.set(null);
    this.exporting.run(this.api.export(report, from, to, format), blob => {
      saveBlob(blob, name);
      this.downloaded.set(name);
    });
  }
}
