import { HTTP_INTERCEPTORS, HttpClient, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { UtcDatesInterceptor, markUtcDates } from './utc-dates';

describe('markUtcDates (fechas UTC de la API)', () => {
  it('marca como UTC las fechas con hora sin zona', () => {
    expect(markUtcDates('2026-12-04T02:59:00')).toBe('2026-12-04T02:59:00Z');
    expect(markUtcDates('2026-12-04T02:59:00.1234567')).toBe('2026-12-04T02:59:00.1234567Z');
  });

  it('no modifica fechas sin hora, con zona ni textos comunes', () => {
    expect(markUtcDates('2026-12-03')).toBe('2026-12-03');
    expect(markUtcDates('2026-12-04T02:59:00Z')).toBe('2026-12-04T02:59:00Z');
    expect(markUtcDates('2026-12-04T02:59:00-05:00')).toBe('2026-12-04T02:59:00-05:00');
    expect(markUtcDates('Caja 01')).toBe('Caja 01');
  });

  it('recorre objetos y listas anidadas sin alterar otros tipos', () => {
    const result = markUtcDates({ id: 5, ok: true, items: [{ paymentDate: '2026-12-04T02:59:00', amount: 30 }], turnDate: '2026-12-03', none: null });
    expect(result).toEqual({ id: 5, ok: true, items: [{ paymentDate: '2026-12-04T02:59:00Z', amount: 30 }], turnDate: '2026-12-03', none: null });
  });

  it('la hora local resultante corresponde al día de negocio en Ecuador (UTC-5)', () => {
    const local = new Date(markUtcDates('2026-12-04T02:59:00'));
    expect(local.getTime()).toBe(Date.UTC(2026, 11, 4, 2, 59, 0));
  });
});

describe('UtcDatesInterceptor', () => {
  const setup = () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting(),
        { provide: HTTP_INTERCEPTORS, useClass: UtcDatesInterceptor, multi: true },
      ],
    });
    return { http: TestBed.inject(HttpClient), backend: TestBed.inject(HttpTestingController) };
  };

  it('marca las fechas de las respuestas JSON', () => {
    const { http, backend } = setup();
    let body: unknown;
    http.get('/api/x').subscribe(b => (body = b));
    backend.expectOne('/api/x').flush({ at: '2026-12-04T02:59:00' });
    expect(body).toEqual({ at: '2026-12-04T02:59:00Z' });
  });

  it('entrega intactas las descargas binarias (comprobantes, exportaciones, CSV de errores)', async () => {
    const { http, backend } = setup();
    let body: unknown;
    http.get('/api/file', { responseType: 'blob' }).subscribe(b => (body = b));
    backend.expectOne('/api/file').flush(new Blob(['%PDF-1.4'], { type: 'application/pdf' }));
    expect(body).toBeInstanceOf(Blob);
    expect(await (body as Blob).text()).toBe('%PDF-1.4');
  });
});
