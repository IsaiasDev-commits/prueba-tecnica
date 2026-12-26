import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { CashSessionSummary } from '../../../core/models/models';
import { CashSessionsComponent } from './cash-sessions.component';

const row = (over: Partial<CashSessionSummary> = {}): CashSessionSummary => ({
  cashSessionId: 1, cashId: 1, cashDescription: 'Caja 1', userId: 5, username: 'cajero01', fullName: 'Cajero Uno',
  startDate: '2026-12-15T13:00:00Z', endDate: '2026-12-15T21:00:00Z', status: 'balanced', openingAmount: 20, expectedCash: 45.5,
  declaredCash: 45.5, difference: 0, closeNote: null, paymentsCount: 1, paymentsTotal: 25.5, byMethod: [], ...over,
});

describe('CashSessionsComponent', () => {
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    backend = TestBed.inject(HttpTestingController);
  });
  afterEach(() => backend.verify());

  const render = () => {
    const fixture = TestBed.createComponent(CashSessionsComponent);
    fixture.detectChanges();
    backend.expectOne('/api/cashes').flush([]);
    return fixture;
  };

  it('pide los últimos 7 días y muestra faltantes y sesiones sin arqueo de forma legible', () => {
    const fixture = render();
    const req = backend.expectOne(r => r.url === '/api/cash-sessions');
    expect(req.request.params.get('from')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(req.request.params.has('status')).toBe(false);
    req.flush({
      items: [
        row({ cashSessionId: 2, status: 'difference', declaredCash: 45, difference: -0.5, closeNote: 'Cambio mal entregado' }),
        row({ cashSessionId: 3, status: 'uncounted', declaredCash: null, difference: null }),
      ],
      page: 1, pageSize: 20, totalCount: 2,
    });
    fixture.detectChanges();

    const rows = [...(fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr')].map(r => r.textContent?.replace(/\s+/g, ' '));
    expect(rows[0]).toContain('Faltante $0.50');
    expect(rows[0]).toContain('Con diferencia');
    expect(rows[1]).toContain('Sin arqueo');
  });

  it('filtrar por situación vuelve a la primera página con el filtro', () => {
    const fixture = render();
    backend.expectOne(r => r.url === '/api/cash-sessions').flush({ items: [], page: 1, pageSize: 20, totalCount: 0 });

    fixture.componentInstance.filter.patchValue({ status: 'difference' });
    fixture.componentInstance.search();
    const req = backend.expectOne(r => r.url === '/api/cash-sessions');
    expect(req.request.params.get('status')).toBe('difference');
    expect(req.request.params.get('page')).toBe('1');
    req.flush({ items: [], page: 1, pageSize: 20, totalCount: 0 });
  });
});
