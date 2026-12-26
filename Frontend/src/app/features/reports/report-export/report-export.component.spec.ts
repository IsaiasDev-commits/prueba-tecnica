import { vi } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MAX_EXPORT_DAYS, ReportExportComponent, exportFileName, rangeDays } from './report-export.component';

describe('ReportExportComponent', () => {
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    backend = TestBed.inject(HttpTestingController);
  });
  afterEach(() => { backend.verify(); vi.restoreAllMocks(); });

  it('cuenta los días del rango con ambos extremos y arma el nombre que propone la API', () => {
    expect(rangeDays('2026-12-15', '2026-12-15')).toBe(1);
    expect(rangeDays('2026-01-01', '2026-04-03')).toBe(MAX_EXPORT_DAYS);
    expect(rangeDays('2026-03-01', '2026-03-31')).toBe(31);
    expect(exportFileName('turns', '2026-12-01', '2026-12-15', 'csv')).toBe('turnos-20261201-20261215.csv');
  });

  it('descarga el archivo pedido con el nombre de la API', () => {
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const fixture = TestBed.createComponent(ReportExportComponent);
    fixture.detectChanges();
    const c = fixture.componentInstance;
    c.form.setValue({ report: 'turns', format: 'csv', from: '2026-12-01', to: '2026-12-15' });

    c.submit();
    const req = backend.expectOne(r => r.url === '/api/reports/turns');
    expect(req.request.responseType).toBe('blob');
    expect(req.request.params.get('from')).toBe('2026-12-01');
    expect(req.request.params.get('to')).toBe('2026-12-15');
    expect(req.request.params.get('format')).toBe('csv');
    req.flush(new Blob(['x']));
    fixture.detectChanges();

    expect(create).toHaveBeenCalled();
    expect(click).toHaveBeenCalledOnce();
    expect((fixture.nativeElement as HTMLElement).querySelector('[role=status]')?.textContent).toContain('turnos-20261201-20261215.csv');
  });

  it('no consulta la API con un rango invertido o mayor que el máximo y explica por qué', () => {
    const fixture = TestBed.createComponent(ReportExportComponent);
    fixture.detectChanges();
    const c = fixture.componentInstance;

    c.form.patchValue({ from: '2026-12-15', to: '2026-12-01' });
    c.submit();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('#exp-range-error')?.textContent).toContain('posterior');

    c.form.patchValue({ from: '2026-01-01', to: '2026-04-04' });
    c.submit();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('#exp-range-error')?.textContent).toContain(`${MAX_EXPORT_DAYS} días`);
    backend.expectNone(() => true);
  });
});
