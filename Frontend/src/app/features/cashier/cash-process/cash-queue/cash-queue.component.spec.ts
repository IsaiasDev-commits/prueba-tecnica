import { TestBed } from '@angular/core/testing';
import { CashDeskFacade } from '../cash-desk.facade';
import { DeskTestBed, expectPath, flushStartup, inAttention, paged, prepareAttention, session, setupDeskTestBed, turn } from '../cash-desk.testing';
import { CashQueueComponent } from './cash-queue.component';

describe('CashQueueComponent', () => {
  let t: DeskTestBed;
  let desk: CashDeskFacade;

  beforeEach(() => {
    t = setupDeskTestBed();
    desk = TestBed.inject(CashDeskFacade);
  });
  afterEach(() => t.backend.verify());

  const render = () => {
    const fixture = TestBed.createComponent(CashQueueComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };
  const callButtons = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('button')].filter(b => b.textContent?.trim() === 'Llamar');

  it('lista los turnos y permite llamar uno pendiente con un nombre accesible que identifica el turno', () => {
    desk.init();
    flushStartup(t.backend, session, [turn(), turn({ turnId: 101, description: 'AC0002' })]);
    const el = render();

    expect(el.querySelectorAll('.queue-item')).toHaveLength(2);
    const [first] = callButtons(el);
    expect(first.getAttribute('aria-label')).toBe('Llamar el turno AC0001');
    first.click();
    expectPath(t.backend, '/api/turns/100/call', 'POST').flush(inAttention());
    expectPath(t.backend, '/api/turns/queue/1').flush([inAttention()]);
    expectPath(t.backend, '/api/attentions').flush(paged([]));
  });

  it('con un turno en atención no se puede llamar a otro', () => {
    prepareAttention(t.backend, desk, false);
    const el = render();
    expect(callButtons(el).every(b => b.disabled)).toBe(true);
    expect(el.textContent).toContain('Atendiendo');
  });

  it('si la cola no carga muestra el error con reintento', () => {
    desk.init();
    flushStartup(t.backend, null);
    desk.checkSession();
    t.backend.expectOne('/api/cashes/session').flush(session);
    expectPath(t.backend, '/api/turns/queue/1').flush(null, { status: 500, statusText: 'Error' });
    const el = render();
    expect(el.querySelector('app-load-state')).not.toBeNull();
    expect(el.querySelector('.queue-item')).toBeNull();
  });
});
