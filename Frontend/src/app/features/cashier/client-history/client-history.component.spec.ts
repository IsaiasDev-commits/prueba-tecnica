import { vi } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ClientHistoryEvent } from '../../../core/models/models';
import { ClientHistoryComponent, HISTORY_PAGE_SIZE } from './client-history.component';

const ev = (over: Partial<ClientHistoryEvent>): ClientHistoryEvent => ({
  occurredAt: '2026-12-15T15:00:00Z', kind: 'payment', contractId: 50, paymentId: null, relatedId: null, amount: null,
  title: null, detail: null, username: 'cajero01', ...over,
});

describe('ClientHistoryComponent', () => {
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    backend = TestBed.inject(HttpTestingController);
  });
  afterEach(() => backend.verify());

  const render = (clientId: number) => {
    const fixture = TestBed.createComponent(ClientHistoryComponent);
    fixture.componentRef.setInput('clientId', clientId);
    fixture.detectChanges();
    return fixture;
  };

  it('pide el historial paginado del cliente y describe cada tipo de hecho', () => {
    const fixture = render(7);
    const req = backend.expectOne(r => r.url === '/api/clients/7/history');
    expect(req.request.params.get('pageSize')).toBe(String(HISTORY_PAGE_SIZE));
    req.flush({
      items: [
        ev({ kind: 'payment.voided', paymentId: 9, amount: 10, detail: 'Cobro duplicado', username: 'admin2025' }),
        ev({ kind: 'payment', paymentId: 9, amount: 10, title: 'Efectivo', detail: 'Diciembre' }),
        ev({ kind: 'contract.created', contractId: 51, relatedId: 50, amount: 40, title: 'Hogar 300', detail: 'Efectivo' }),
        ev({ kind: 'attention', contractId: null, title: 'Atención al cliente', detail: 'Consulta de factura' }),
      ],
      page: 1, pageSize: HISTORY_PAGE_SIZE, totalCount: 4,
    });
    fixture.detectChanges();

    const items = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.timeline-item')].map(li => li.textContent?.replace(/\s+/g, ' ') ?? '');
    expect(items).toHaveLength(4);
    expect(items[0]).toContain('Pago N.º 9 anulado');
    expect(items[0]).toContain('Motivo: Cobro duplicado');
    expect(items[1]).toContain('Ref.: Diciembre');
    expect(items[1]).toContain('Comprobante (PDF)');
    expect(items[0]).not.toContain('Comprobante (PDF)');
    expect(items[2]).toContain('Cambio de servicio: contrato N.º 51 (sustituye al N.º 50)');
    expect(items[3]).toContain('Consulta de factura');
  });

  it('el botón del comprobante conserva el foco mientras descarga (no se deshabilita: cerraría el diálogo con Escape)', () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const fixture = render(7);
    backend.expectOne(r => r.url === '/api/clients/7/history')
      .flush({ items: [ev({ kind: 'payment', paymentId: 9, amount: 10 })], page: 1, pageSize: 10, totalCount: 1 });
    fixture.detectChanges();
    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.timeline-item button')!;
    document.body.appendChild(fixture.nativeElement);
    button.focus();

    button.click();
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(document.activeElement).toBe(button);
    button.click(); // un segundo clic durante la descarga no pide otro archivo
    backend.expectOne('/api/payments/9/receipt').flush(new Blob(['%PDF']));
    fixture.detectChanges();
    expect(button.getAttribute('aria-busy')).toBe('false');
    vi.restoreAllMocks();
  });

  it('al cambiar de cliente vuelve a la primera página del nuevo cliente', () => {
    const fixture = render(7);
    backend.expectOne(r => r.url === '/api/clients/7/history').flush({ items: [], page: 1, pageSize: 10, totalCount: 0 });

    fixture.componentRef.setInput('clientId', 8);
    fixture.detectChanges();
    const req = backend.expectOne(r => r.url === '/api/clients/8/history');
    expect(req.request.params.get('page')).toBe('1');
    req.flush({ items: [], page: 1, pageSize: 10, totalCount: 0 });
  });
});
