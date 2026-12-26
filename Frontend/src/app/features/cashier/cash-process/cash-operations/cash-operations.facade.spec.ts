import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { CashDeskFacade } from '../cash-desk.facade';
import { DeskTestBed, contract, expectPath, paged, prepareAttention, setupDeskTestBed } from '../cash-desk.testing';
import { CashOperationsFacade } from './cash-operations.facade';

describe('CashOperationsFacade', () => {
  let t: DeskTestBed;
  let ops: CashOperationsFacade;

  /** Caja abierta, turno en atención y cliente seleccionado con un contrato vigente. */
  beforeEach(() => {
    t = setupDeskTestBed([CashOperationsFacade]);
    ops = TestBed.inject(CashOperationsFacade);
    prepareAttention(t.backend, TestBed.inject(CashDeskFacade));
  });

  afterEach(() => t.backend.verify());

  const reloads = () => {
    expectPath(t.backend, '/api/contracts').flush(paged([contract()]));
    expectPath(t.backend, '/api/attentions').flush(paged([]));
  };
  const payment = { contractId: 50, amount: 25, methodPaymentId: null, reference: null };

  it('un pago reintentado tras un fallo reutiliza la clave de idempotencia; tras el éxito el siguiente pago usa otra', () => {
    let cleared = 0;
    ops.pay(payment, () => cleared++);
    const first = expectPath(t.backend, '/api/payments', 'POST');
    const key = first.request.headers.get('Idempotency-Key');
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    first.flush(null, { status: 0, statusText: 'Unknown Error' });
    expect(cleared).toBe(0);

    ops.pay(payment, () => cleared++);
    const retry = expectPath(t.backend, '/api/payments', 'POST');
    expect(retry.request.headers.get('Idempotency-Key')).toBe(key);
    expect(retry.request.body).toEqual({ turnId: 100, ...payment });
    retry.flush({ paymentId: 1, amount: 25 });
    expect(cleared).toBe(1);
    expect(t.toast.shown.at(-1)).toEqual({ kind: 'success', message: 'Pago de 25.00 USD registrado.' });
    reloads();

    ops.pay(payment, () => cleared++);
    const next = expectPath(t.backend, '/api/payments', 'POST');
    expect(next.request.headers.get('Idempotency-Key')).not.toBe(key);
    next.flush({ paymentId: 2, amount: 25 });
    reloads();
  });

  it('cancelar un contrato exige confirmar; si se vuelve atrás no se envía y el formulario no se limpia', async () => {
    let cleared = 0;
    t.confirm.answer = false;
    await ops.cancelContract(50, 'Cambio de domicilio', () => cleared++);
    t.backend.expectNone('/api/contracts/50/cancel');
    expect(cleared).toBe(0);

    t.confirm.answer = true;
    await ops.cancelContract(50, 'Cambio de domicilio', () => cleared++);
    const req = expectPath(t.backend, '/api/contracts/50/cancel', 'POST');
    expect(req.request.body).toEqual({ turnId: 100, reason: 'Cambio de domicilio' });
    req.flush(contract({ statusId: 'CAN' }));
    expect(cleared).toBe(1);
    reloads();
  });

  it('contratar envía turno, cliente y plan; si el servidor rechaza, el formulario conserva los datos', () => {
    let cleared = 0;
    ops.hire({ serviceId: 2, methodPaymentId: 1, termMonths: 12 }, () => cleared++);
    const req = expectPath(t.backend, '/api/contracts', 'POST');
    expect(req.request.body).toEqual({ turnId: 100, clientId: 7, serviceId: 2, methodPaymentId: 1, termMonths: 12 });
    req.flush({ title: 'Cliente inactivo' }, { status: 409, statusText: 'Conflict' });
    expect(cleared).toBe(0);
  });

  it('tras un pago ofrece su comprobante y lo descarga como PDF con el nombre de la API', () => {
    const created: string[] = [];
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => { created.push('blob:1'); return 'blob:1'; });
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { created.push(this.download); });
    try {
      ops.pay(payment, () => undefined);
      expectPath(t.backend, '/api/payments', 'POST').flush({ paymentId: 123, amount: 25 });
      reloads();
      expect(ops.lastPayment()?.paymentId).toBe(123);

      ops.downloadReceipt(ops.lastPayment()!);
      const req = expectPath(t.backend, '/api/payments/123/receipt');
      expect(req.request.responseType).toBe('blob');
      req.flush(new Blob(['%PDF-1.4'], { type: 'application/pdf' }));
      expect(created).toEqual(['blob:1', 'comprobante-000123.pdf']);
      expect(revoke).toHaveBeenCalledWith('blob:1');
    } finally {
      createUrl.mockRestore(); revoke.mockRestore(); click.mockRestore();
    }
  });
});
