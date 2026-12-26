import { EnvironmentInjector, createEnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { CashDeskFacade, QUEUE_REFRESH_MS } from './cash-desk.facade';
import {
  DeskTestBed, client, contract, expectPath, flushStartup, inAttention, paged, session, setupDeskTestBed, summary, turn,
} from './cash-desk.testing';

describe('CashDeskFacade', () => {
  let t: DeskTestBed;
  let desk: CashDeskFacade;

  beforeEach(() => {
    t = setupDeskTestBed();
    desk = TestBed.inject(CashDeskFacade);
  });

  afterEach(() => t.backend.verify());

  it('sin caja abierta lista las cajas del cajero; con caja abierta carga la cola y el historial del turno en atención', () => {
    desk.init();
    flushStartup(t.backend, null);
    expect(desk.session()).toBeNull();
    expect(desk.cashes.loaded()).toBe(true);

    desk.checkSession();
    t.backend.expectOne('/api/cashes/session').flush(session);
    expectPath(t.backend, '/api/turns/queue/1').flush([inAttention(), turn({ turnId: 101, description: 'AC0002' })]);

    expect(desk.current()?.turnId).toBe(100);
    expect(desk.pendingCount()).toBe(1);
    expectPath(t.backend, '/api/attentions').flush(paged([]));
    expect(desk.attentions.loaded()).toBe(true);
  });

  it('un turno en atención de otro cajero no es el turno actual', () => {
    desk.init();
    flushStartup(t.backend, session, [inAttention({ cashierUsername: 'otro' })]);
    expect(desk.current()).toBeNull();
  });

  it('si la cola no carga, queda en error para mostrar el reintento (no se queda vacía en silencio)', () => {
    desk.init();
    flushStartup(t.backend, null);
    desk.checkSession();
    t.backend.expectOne('/api/cashes/session').flush(session);
    expectPath(t.backend, '/api/turns/queue/1').flush(null, { status: 500, statusText: 'Error' });
    expect(desk.queue.failed()).toBe(true);
  });

  it('si los catálogos no cargan quedan en error y loadCatalogs() reintenta', () => {
    desk.loadCatalogs();
    expectPath(t.backend, '/api/services').flush(null, { status: 503, statusText: 'Unavailable' });
    expectPath(t.backend, '/api/method-payments').flush([]);
    expect(desk.services.failed()).toBe(true);

    desk.loadCatalogs();
    expectPath(t.backend, '/api/services').flush([]);
    expectPath(t.backend, '/api/method-payments').flush([]);
    expect(desk.services.failed()).toBe(false);
  });

  it('refresca la cola cada 20 s en segundo plano y deja de hacerlo al destruirse la pantalla', () => {
    vi.useFakeTimers();
    try {
      // Inyector propio (como el de la pantalla) para poder destruirlo dentro de la prueba.
      const screen = createEnvironmentInjector([CashDeskFacade], TestBed.inject(EnvironmentInjector));
      const own = screen.get(CashDeskFacade);
      own.init();
      flushStartup(t.backend, session, []);
      vi.advanceTimersByTime(QUEUE_REFRESH_MS);
      expectPath(t.backend, '/api/turns/queue/1').flush([]);

      screen.destroy();
      vi.advanceTimersByTime(QUEUE_REFRESH_MS * 3);
      t.backend.expectNone('/api/turns/queue/1');
    } finally {
      vi.useRealTimers();
    }
  });

  it('abrir una caja envía el fondo inicial y arranca la sesión', () => {
    desk.init();
    flushStartup(t.backend, null);
    const cash = { cashId: 1, cashDescription: 'Caja 1', active: true, users: [], sessionUserId: null, sessionUsername: null, sessionStart: null };
    desk.beginOpen(cash);
    expect(desk.opening()).toBe(cash);

    desk.openCash(cash, 25);
    const req = expectPath(t.backend, '/api/cashes/1/open', 'POST');
    expect(req.request.body).toEqual({ openingAmount: 25 });
    req.flush({ ...session, openingAmount: 25 });

    expect(desk.opening()).toBeNull();
    expect(desk.session()?.openingAmount).toBe(25);
    expectPath(t.backend, '/api/turns/queue/1').flush([]);
  });

  it('con un turno en atención no deja empezar el cierre', () => {
    desk.init();
    flushStartup(t.backend, session, [inAttention()]);
    expectPath(t.backend, '/api/attentions').flush(paged([]));

    desk.beginClose();
    expect(desk.closing()).toBe(false);
    expect(t.toast.shown.map(s => s.kind)).toEqual(['warning']);
    t.backend.expectNone('/api/cashes/session/summary');
  });

  it('el cierre muestra el arqueo previo, envía lo contado y avisa del faltante', () => {
    desk.init();
    flushStartup(t.backend, session, []);
    desk.beginClose();
    expect(desk.closing()).toBe(true);
    expectPath(t.backend, '/api/cashes/session/summary').flush(summary());
    expect(desk.closeSummary.value()?.expectedCash).toBe(45.5);

    desk.closeCash({ declaredCash: 45, note: 'Cambio mal entregado' });
    const req = expectPath(t.backend, '/api/cashes/1/close', 'POST');
    expect(req.request.body).toEqual({ declaredCash: 45, note: 'Cambio mal entregado' });
    req.flush(summary({ status: 'difference', declaredCash: 45, difference: -0.5, endDate: '2026-12-15T21:00:00Z' }));

    expect(desk.closing()).toBe(false);
    expect(desk.session()).toBeNull();
    expect(t.toast.shown.at(-1)?.message).toMatch(/faltante de \$0[.,]50/);
    expectPath(t.backend, '/api/cashes/mine').flush([]);
  });

  it('si el servidor rechaza el cierre la caja sigue abierta y el error llega al formulario', () => {
    desk.init();
    flushStartup(t.backend, session, []);
    desk.beginClose();
    expectPath(t.backend, '/api/cashes/session/summary').flush(summary());
    let received: unknown;
    desk.closeCash({ declaredCash: 1, note: null }, e => (received = e));
    expectPath(t.backend, '/api/cashes/1/close', 'POST').flush({ errors: { note: ['Explique la diferencia.'] } }, { status: 400, statusText: 'Bad Request' });

    expect(received).toBeTruthy();
    expect(desk.closing()).toBe(true);
    expect(desk.session()).not.toBeNull();
  });

  it('buscar un cliente inexistente (404) habilita el registro sin mostrar error; otro error sí avisa', () => {
    desk.findClient('0999999999');
    t.backend.expectOne('/api/clients/by-identification/0999999999').flush(null, { status: 404, statusText: 'Not Found' });
    expect(desk.notFound()).toBe(true);
    expect(t.toast.shown).toEqual([]);

    desk.findClient('0999999999');
    t.backend.expectOne('/api/clients/by-identification/0999999999').flush(null, { status: 500, statusText: 'Error' });
    expect(desk.notFound()).toBe(false);
    expect(t.toast.shown.map(s => s.kind)).toEqual(['error']);
  });

  it('al seleccionar un cliente carga sus contratos y separa los vigentes', () => {
    desk.findClient(client.identification);
    t.backend.expectOne(`/api/clients/by-identification/${client.identification}`).flush(client);
    expectPath(t.backend, '/api/contracts').flush(paged([contract(), contract({ contractId: 51, statusId: 'CAN' })]));
    expect(desk.client()?.clientId).toBe(7);
    expect(desk.activeContracts().map(c => c.contractId)).toEqual([50]);
  });

  it('una operación a la vez: un segundo envío mientras hay otro en curso se ignora', () => {
    desk.init();
    flushStartup(t.backend, session, [turn(), turn({ turnId: 101 })]);
    desk.call(turn());
    desk.call(turn({ turnId: 101 }));
    expectPath(t.backend, '/api/turns/100/call', 'POST').flush(inAttention());
    t.backend.expectNone('/api/turns/101/call');
    expectPath(t.backend, '/api/turns/queue/1').flush([inAttention()]);
    expectPath(t.backend, '/api/attentions').flush(paged([]));
  });
});
