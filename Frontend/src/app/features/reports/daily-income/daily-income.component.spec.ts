import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { DailyIncome } from '../../../core/models/models';
import { DailyIncomeComponent } from './daily-income.component';

const report: DailyIncome = {
  date: '2026-12-15', paymentsCount: 4, total: 85.5,
  byCash: [
    { cashId: 1, cashDescription: 'Caja 1', count: 3, amount: 80.5, cashAmount: 40.5 },
    { cashId: null, cashDescription: 'Sin caja asociada', count: 1, amount: 5, cashAmount: 0 },
  ],
  byCashier: [{ userId: 5, username: 'cajero01', fullName: 'Cajero Uno', count: 4, amount: 85.5, cashAmount: 40.5 }],
  byMethod: [{ methodPaymentId: 1, description: 'Efectivo', count: 2, amount: 40.5 }, { methodPaymentId: 2, description: 'Tarjeta', count: 2, amount: 45 }],
  voidedCount: 1, voidedAmount: 10,
};

describe('DailyIncomeComponent', () => {
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    backend = TestBed.inject(HttpTestingController);
  });
  afterEach(() => backend.verify());

  it('pide el día de hoy y muestra totales, formas de pago, anulados y los pagos sin caja', () => {
    const fixture = TestBed.createComponent(DailyIncomeComponent);
    fixture.detectChanges();
    const req = backend.expectOne(r => r.url === '/api/reports/daily-income');
    expect(req.request.params.get('date')).toBe(fixture.componentInstance.date.value);
    req.flush(report);
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') ?? '';
    expect(text).toContain('$85.50');
    expect(text).toContain('Tarjeta');
    expect(text).toContain('1 pagos (no suman)');
    expect(text).toContain('Sin caja asociada');
    expect(fixture.componentInstance.share(40.5)).toBe(47);
  });

  it('consultar otro día envía esa fecha', () => {
    const fixture = TestBed.createComponent(DailyIncomeComponent);
    fixture.detectChanges();
    backend.expectOne(r => r.url === '/api/reports/daily-income').flush(report);

    fixture.componentInstance.date.setValue('2026-12-01');
    fixture.componentInstance.load();
    const req = backend.expectOne(r => r.url === '/api/reports/daily-income');
    expect(req.request.params.get('date')).toBe('2026-12-01');
    req.flush({ ...report, byCash: [], byCashier: [], byMethod: [], total: 0, paymentsCount: 0 });
  });
});
