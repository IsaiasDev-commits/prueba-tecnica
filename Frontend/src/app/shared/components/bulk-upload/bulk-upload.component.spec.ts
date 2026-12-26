import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ImportJob } from '../../../core/models/models';
import { ClientsApi, UsersApi } from '../../../core/api';
import { ToastService } from '../../../core/services/toast.service';
import { BulkUploadComponent, MAX_BULK_BYTES, progressOf } from './bulk-upload.component';

const job = (over: Partial<ImportJob> = {}): ImportJob => ({
  id: 'b3f1c2d4-0000-4000-8000-000000000001', kind: 'clients', status: 'Queued', fileName: 'clientes.csv', fileBytes: 10,
  createdBy: 1, createdByUsername: 'cajero', createdAt: '2026-12-12T10:00:00Z', startedAt: null, finishedAt: null,
  totalRows: 0, processedRows: 0, createdRows: 0, failedRows: 0, failureReason: null, ...over,
});
const url = (path = '') => `/api/imports/${job().id}${path}`;
const csv = (bytes = 10, name = 'clientes.csv') => new File([new Uint8Array(bytes)], name, { type: 'text/csv' });

describe('BulkUploadComponent (carga en segundo plano)', () => {
  let backend: HttpTestingController;
  let toast: { success: ReturnType<typeof vi.fn>; warning: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let component: BulkUploadComponent;
  let finished: ImportJob[];

  beforeEach(() => {
    vi.useFakeTimers();
    toast = { success: vi.fn(), warning: vi.fn(), info: vi.fn(), error: vi.fn() };
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ToastService, useValue: toast }],
    });
    backend = TestBed.inject(HttpTestingController);
    const clients = TestBed.inject(ClientsApi);
    component = TestBed.runInInjectionContext(() => new BulkUploadComponent());
    component.uploader = file => clients.bulk(file);
    finished = [];
    component.uploaded.subscribe(j => finished.push(j));
  });

  afterEach(() => {
    backend.verify();
    vi.useRealTimers();
  });

  const upload = (status: 200 | 202, body: ImportJob) => {
    component.select(csv());
    component.submit();
    backend.expectOne('/api/clients/bulk').flush(body, { status, statusText: status === 200 ? 'OK' : 'Accepted' });
  };

  it('acepta archivos de hasta 50 MB y rechaza los mayores o de otro formato antes de subirlos', () => {
    component.select(csv(MAX_BULK_BYTES));
    expect(component.file).not.toBeNull();
    component.select(csv(MAX_BULK_BYTES + 1));
    expect(component.file).toBeNull();
    expect(component.fileError).toContain('50 MB');
    component.select(csv(10, 'datos.txt'));
    expect(component.fileError).toContain('.xlsx o .csv');
  });

  it('sigue el progreso hasta que termina, muestra la primera página de errores y avisa una sola vez', () => {
    upload(202, job());
    expect(component.busy()).toBe(true);

    vi.advanceTimersByTime(1000);
    backend.expectOne(url()).flush(job({ status: 'Running', totalRows: 1000, processedRows: 500, createdRows: 490, failedRows: 10 }));
    expect(component.progress()).toBe(50);
    expect(finished).toEqual([]);

    vi.advanceTimersByTime(1000);
    backend.expectOne(url()).flush(job({ status: 'Completed', totalRows: 1000, processedRows: 1000, createdRows: 980, failedRows: 20 }));
    backend.expectOne(r => r.url === url('/errors') && r.params.get('page') === '1' && r.params.get('pageSize') === '50')
      .flush({ items: [{ row: 27, message: 'El correo no es válido.' }], page: 1, pageSize: 50, totalCount: 20 });

    expect(component.busy()).toBe(false);
    expect(component.progress()).toBe(100);
    expect(component.errors()).toEqual([{ row: 27, message: 'El correo no es válido.' }]);
    expect(toast.success).toHaveBeenCalledWith('Se registraron 980 de 1000 filas.');
    expect(finished).toHaveLength(1);

    vi.advanceTimersByTime(5000); // terminado: no se vuelve a consultar
    backend.expectNone(url());
  });

  it('un archivo ya cargado (200) muestra el resultado existente sin consultar el progreso', () => {
    upload(200, job({ status: 'Completed', totalRows: 5, processedRows: 5, createdRows: 5 }));

    expect(toast.info).toHaveBeenCalled();
    expect(component.finished()).toBe(true);
    expect(finished).toHaveLength(1);
    vi.advanceTimersByTime(3000);
    backend.expectNone(url());
  });

  it('una importación fallida muestra el motivo', () => {
    upload(202, job({ status: 'Running' }));
    vi.advanceTimersByTime(1000);
    backend.expectOne(url()).flush(job({ status: 'Failed', failureReason: 'El archivo tiene 150.000 filas; el máximo por carga es 100.000.' }));

    expect(toast.error).toHaveBeenCalledWith('El archivo tiene 150.000 filas; el máximo por carga es 100.000.');
    expect(component.busy()).toBe(false);
  });

  it('pagina los errores y descarga el CSV completo', () => {
    upload(200, job({ status: 'Completed', totalRows: 200, processedRows: 200, createdRows: 80, failedRows: 120 }));
    backend.expectOne(r => r.url === url('/errors')).flush({ items: [], page: 1, pageSize: 50, totalCount: 120 });
    expect(component.errorPages()).toBe(3);

    component.loadErrors(2);
    backend.expectOne(r => r.url === url('/errors') && r.params.get('page') === '2').flush({ items: [], page: 2, pageSize: 50, totalCount: 120 });
    expect(component.errorsPage()).toBe(2);

    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    component.downloadErrors();
    const request = backend.expectOne(url('/errors.csv'));
    expect(request.request.responseType).toBe('blob');
    request.flush(new Blob(['fila;error']));
    expect(URL.createObjectURL).toHaveBeenCalled();
  });

  it('el servicio de usuarios distingue una carga nueva (202) de un archivo repetido (200)', () => {
    const users = TestBed.inject(UsersApi);
    let duplicate: boolean | undefined;
    users.bulk(csv(10, 'u.csv')).subscribe(r => (duplicate = r.duplicate));
    backend.expectOne('/api/users/bulk').flush(job({ kind: 'users' }), { status: 202, statusText: 'Accepted' });
    expect(duplicate).toBe(false);
  });
});

describe('progressOf', () => {
  it('0 mientras se cuentan las filas, proporcional después y 100 al completar', () => {
    expect(progressOf(job({ status: 'Running' }))).toBe(0);
    expect(progressOf(job({ status: 'Running', totalRows: 3, processedRows: 1 }))).toBe(33);
    expect(progressOf(job({ status: 'Completed', totalRows: 0 }))).toBe(100);
  });
});
