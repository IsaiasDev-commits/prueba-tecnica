import { Component, DestroyRef, EventEmitter, Input, Output, computed, inject, signal } from '@angular/core';
import { submission } from '../../state/submission';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subscription, switchMap, takeWhile, timer } from 'rxjs';
import { BulkUpload, ImportError, ImportJob } from '../../../core/models/models';
import { ImportsApi } from '../../../core/api';
import { ToastService } from '../../../core/services/toast.service';
import { uniqueId } from '../../utils/unique-id';
import { IconComponent } from '../icon/icon.component';
import { DecimalPipe } from '@angular/common';
import { saveBlob } from '../../utils/download';

/** Límite de la API (413 por encima); se comprueba antes de subir para no esperar la respuesta. */
export const MAX_BULK_BYTES = 50 * 1024 * 1024;
export const ERRORS_PAGE_SIZE = 50;
const POLL_MS = 1000;

export function isFinished(job: ImportJob): boolean {
  return job.status === 'Completed' || job.status === 'Failed';
}

/** Porcentaje procesado (0 mientras se cuentan las filas). */
export function progressOf(job: ImportJob): number {
  if (job.status === 'Completed') return 100;
  return job.totalRows > 0 ? Math.floor((job.processedRows * 100) / job.totalRows) : 0;
}

/**
 * Carga masiva desde .xlsx o .csv: sube el archivo, que la API encola, y sigue el progreso del trabajo hasta que
 * termina. Los errores por fila se consultan por páginas y se pueden descargar completos en CSV.
 */
@Component({
  selector: 'app-bulk-upload',
  templateUrl: './bulk-upload.component.html',
  imports: [IconComponent, DecimalPipe],
})
export class BulkUploadComponent {
  @Input() title = 'Carga masiva';
  @Input() columns: string[] = [];
  @Input() sample: string[] = [];
  /** Nota bajo las columnas (p. ej. que los usuarios reciben un correo para su contraseña). */
  @Input() note = '';
  @Input({ required: true }) uploader!: (file: File) => Observable<BulkUpload>;
  /** Se emite cuando el trabajo termina (con o sin filas registradas). */
  @Output() uploaded = new EventEmitter<ImportJob>();

  private toast = inject(ToastService);
  private imports = inject(ImportsApi);
  private destroyRef = inject(DestroyRef);
  private polling?: Subscription;

  readonly inputId = uniqueId('bulk-file-');
  readonly maxMb = MAX_BULK_BYTES / 1024 / 1024;
  file: File | null = null;
  dragOver = false;
  fileError = '';

  readonly busy = signal(false);
  readonly job = signal<ImportJob | null>(null);
  readonly errors = signal<ImportError[]>([]);
  readonly errorsTotal = signal(0);
  readonly errorsPage = signal(1);
  /** Descarga del CSV de errores en curso (evita descargas duplicadas). */
  readonly downloading = submission();
  readonly finished = computed(() => { const j = this.job(); return j !== null && isFinished(j); });
  readonly progress = computed(() => { const j = this.job(); return j ? progressOf(j) : 0; });
  readonly errorPages = computed(() => Math.max(1, Math.ceil(this.errorsTotal() / ERRORS_PAGE_SIZE)));

  constructor() {
    this.destroyRef.onDestroy(() => this.polling?.unsubscribe());
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragOver = false;
    this.select(event.dataTransfer?.files?.[0] ?? null);
  }

  onFile(event: Event): void {
    this.select((event.target as HTMLInputElement).files?.[0] ?? null);
  }

  select(file: File | null): void {
    this.fileError = '';
    this.file = null;
    if (!file) return;
    const ext = file.name.toLowerCase().split('.').pop();
    if (ext !== 'xlsx' && ext !== 'csv') { this.fileError = 'Seleccione un archivo .xlsx o .csv.'; return; }
    if (file.size > MAX_BULK_BYTES) { this.fileError = `El archivo no puede superar ${this.maxMb} MB.`; return; }
    this.file = file;
  }

  submit(): void {
    if (!this.file || this.busy()) return;
    this.busy.set(true);
    this.polling?.unsubscribe();
    this.job.set(null);
    this.errors.set([]);
    this.errorsTotal.set(0);
    this.uploader(this.file).subscribe({
      next: ({ job, duplicate }) => {
        this.file = null;
        if (duplicate) this.toast.info('Este archivo ya se había cargado; se muestra el resultado de esa carga.');
        this.follow(job);
      },
      error: () => this.busy.set(false),
    });
  }

  /** Consulta el trabajo cada segundo hasta que termina. */
  private follow(job: ImportJob): void {
    this.job.set(job);
    if (isFinished(job)) { this.complete(job, false); return; }
    this.polling = timer(POLL_MS, POLL_MS).pipe(
      switchMap(() => this.imports.get(job.id)),
      takeWhile(j => !isFinished(j), true),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: j => {
        this.job.set(j);
        if (isFinished(j)) this.complete(j, true);
      },
      error: () => {
        this.busy.set(false);
        this.toast.warning('No se pudo consultar el progreso. La carga continúa en el servidor; vuelva a consultarla más tarde.');
      },
    });
  }

  private complete(job: ImportJob, notify: boolean): void {
    this.busy.set(false);
    if (job.failedRows > 0) this.loadErrors(1);
    if (notify) {
      if (job.status === 'Failed') this.toast.error(job.failureReason ?? 'La importación no se pudo completar.');
      else if (job.createdRows > 0) this.toast.success(`Se registraron ${job.createdRows} de ${job.totalRows} filas.`);
      else this.toast.warning('No se registró ninguna fila. Revise los errores.');
    }
    this.uploaded.emit(job);
  }

  loadErrors(page: number): void {
    const job = this.job();
    if (!job) return;
    // Si falla, se conserva la página que se mostraba y el interceptor avisa del error.
    this.imports.errors(job.id, page, ERRORS_PAGE_SIZE).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: result => {
        this.errors.set(result.items);
        this.errorsTotal.set(result.totalCount);
        this.errorsPage.set(result.page);
      },
      error: () => undefined,
    });
  }

  downloadErrors(): void {
    const job = this.job();
    if (!job) return;
    this.downloading.run(this.imports.errorsCsv(job.id), blob => saveBlob(blob, `errores-${job.fileName.replace(/\.[^.]+$/, '')}.csv`));
  }

  downloadTemplate(): void {
    const content = [this.columns.join(','), this.sample.join(',')].join('\n');
    saveBlob(new Blob(['﻿' + content], { type: 'text/csv;charset=utf-8' }), 'plantilla.csv');
  }
}
