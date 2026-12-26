import { TestBed } from '@angular/core/testing';
import { CashDeskFacade } from '../cash-desk.facade';
import { DeskTestBed, contract, expectPath, paged, prepareAttention, setupDeskTestBed } from '../cash-desk.testing';
import { CashOperationsComponent } from './cash-operations.component';

describe('CashOperationsComponent', () => {
  let t: DeskTestBed;

  beforeEach(() => {
    t = setupDeskTestBed();
    prepareAttention(t.backend, TestBed.inject(CashDeskFacade));
  });
  afterEach(() => t.backend.verify());

  const render = () => {
    const fixture = TestBed.createComponent(CashOperationsComponent);
    fixture.autoDetectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, cmp: fixture.componentInstance };
  };
  const tabs = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const key = (target: HTMLElement, k: string) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));

  it('pestañas accesibles: solo la activa es tabulable y el panel está asociado a ella', () => {
    const { el } = render();
    const all = tabs(el);
    expect(all.map(b => b.tabIndex)).toEqual([0, -1, -1, -1, -1, -1]);
    expect(all[0].getAttribute('aria-selected')).toBe('true');
    const panel = el.querySelector('[role="tabpanel"]')!;
    expect(panel.getAttribute('aria-labelledby')).toBe(all[0].id);
    expect(all[0].getAttribute('aria-controls')).toBe(panel.id);
  });

  it('flechas, Inicio y Fin cambian de pestaña y mueven el foco (con vuelta circular)', () => {
    const { el, cmp } = render();
    key(tabs(el)[0], 'ArrowRight');
    expect(cmp.process()).toBe('payment');
    expect(document.activeElement).toBe(tabs(el)[1]);

    key(tabs(el)[1], 'End');
    expect(cmp.process()).toBe('attention');
    key(tabs(el)[5], 'ArrowRight');
    expect(cmp.process()).toBe('hire');
    key(tabs(el)[0], 'ArrowLeft');
    expect(cmp.process()).toBe('attention');
    key(tabs(el)[5], 'Home');
    expect(cmp.process()).toBe('hire');
  });

  it('el pago no se envía incompleto; al elegir el contrato propone su precio y al registrarlo limpia el formulario', () => {
    const { cmp } = render();
    cmp.select('payment');
    cmp.pay();
    t.backend.expectNone('/api/payments');

    cmp.paymentForm.controls.contractId.setValue(50);
    cmp.suggestAmount();
    expect(cmp.paymentForm.controls.amount.value).toBe(25);
    cmp.paymentForm.controls.reference.setValue('  Mensualidad  ');
    cmp.pay();
    const req = expectPath(t.backend, '/api/payments', 'POST');
    expect(req.request.body).toEqual({ turnId: 100, contractId: 50, amount: 25, methodPaymentId: null, reference: 'Mensualidad' });
    req.flush({ paymentId: 1, amount: 25 });
    expect(cmp.paymentForm.controls.contractId.value).toBeNull();
    expectPath(t.backend, '/api/contracts').flush(paged([contract()]));
    expectPath(t.backend, '/api/attentions').flush(paged([]));
  });

  it('cambio de servicio: solo ofrece planes de otra velocidad y al cambiar de contrato se vuelve a pedir el plan', () => {
    const { cmp } = render();
    cmp.serviceForm.controls.contractId.setValue(50);
    expect(cmp.changeOptions().map(s => s.serviceId)).toEqual([2]);
    cmp.serviceForm.controls.newServiceId.setValue(2);
    cmp.serviceForm.controls.contractId.setValue(null);
    expect(cmp.serviceForm.controls.newServiceId.value).toBeNull();
  });
});
