import { TestBed } from '@angular/core/testing';
import { CashDeskFacade } from '../cash-desk.facade';
import { DeskTestBed, expectPath, flushStartup, session, setupDeskTestBed, summary } from '../cash-desk.testing';
import { CashCloseDialogComponent } from './cash-close-dialog.component';

describe('CashCloseDialogComponent', () => {
  let t: DeskTestBed;
  let desk: CashDeskFacade;

  beforeEach(() => {
    t = setupDeskTestBed();
    desk = TestBed.inject(CashDeskFacade);
    desk.init();
    flushStartup(t.backend, session, []);
  });
  afterEach(() => t.backend.verify());

  const open = () => {
    const fixture = TestBed.createComponent(CashCloseDialogComponent);
    desk.beginClose();
    expectPath(t.backend, '/api/cashes/session/summary').flush(summary());
    fixture.detectChanges();
    return fixture;
  };
  const text = (el: HTMLElement) => el.textContent?.replace(/\s+/g, ' ') ?? '';

  it('muestra los cobros por forma de pago y el efectivo esperado (fondo + efectivo, sin tarjeta)', () => {
    const el = open().nativeElement as HTMLElement;
    expect(el.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(text(el.querySelector('.count-expected')!)).toContain('45.50');
  });

  it('calcula la diferencia en vivo y exige observación si no cuadra', () => {
    const fixture = open();
    const dialog = fixture.componentInstance;
    dialog.form.controls.declaredCash.setValue(45);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(dialog.difference()).toBe(-0.5);
    expect(text(el.querySelector('#close-difference')!)).toContain('Faltante');

    dialog.submit();
    expect(dialog.form.controls.note.hasError('required')).toBe(true);
    t.backend.expectNone('/api/cashes/1/close');

    dialog.form.controls.note.setValue('  Cambio mal entregado ');
    dialog.submit();
    expect(expectPath(t.backend, '/api/cashes/1/close', 'POST').request.body).toEqual({ declaredCash: 45, note: 'Cambio mal entregado' });
  });

  it('si cuadra se cierra sin observación', () => {
    const fixture = open();
    const dialog = fixture.componentInstance;
    dialog.form.controls.declaredCash.setValue(45.5);
    fixture.detectChanges();
    expect(dialog.difference()).toBe(0);
    expect(text(fixture.nativeElement.querySelector('#close-difference'))).toContain('Cuadra');

    dialog.submit();
    expect(expectPath(t.backend, '/api/cashes/1/close', 'POST').request.body).toEqual({ declaredCash: 45.5, note: null });
  });

  it('sin importe no envía nada', () => {
    const dialog = open().componentInstance;
    dialog.submit();
    expect(dialog.form.controls.declaredCash.touched).toBe(true);
    t.backend.expectNone('/api/cashes/1/close');
  });
});
