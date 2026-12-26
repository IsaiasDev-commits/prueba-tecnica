import { TestBed } from '@angular/core/testing';
import { CashDeskFacade } from '../cash-desk.facade';
import { DeskTestBed, client, expectPath, paged, prepareAttention, setupDeskTestBed } from '../cash-desk.testing';
import { CashClientComponent } from './cash-client.component';

describe('CashClientComponent', () => {
  let t: DeskTestBed;
  let desk: CashDeskFacade;

  beforeEach(() => {
    t = setupDeskTestBed();
    desk = TestBed.inject(CashDeskFacade);
    prepareAttention(t.backend, desk, false);
  });
  afterEach(() => t.backend.verify());

  const render = () => {
    const fixture = TestBed.createComponent(CashClientComponent);
    fixture.autoDetectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, cmp: fixture.componentInstance };
  };

  it('no busca con una identificación inválida', () => {
    const { cmp } = render();
    cmp.searchForm.controls.identification.setValue('12');
    cmp.search();
    t.backend.expectNone(r => r.url.startsWith('/api/clients'));
  });

  it('si el cliente no existe ofrece registrarlo con la identificación buscada', async () => {
    const { fixture, el, cmp } = render();
    cmp.searchForm.controls.identification.setValue('0912345678');
    cmp.search();
    t.backend.expectOne('/api/clients/by-identification/0912345678').flush(null, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();

    expect(el.querySelector('[role="status"]')?.textContent).toContain('no está registrado');
    expect(cmp.clientForm?.form.controls.identification.value).toBe('0912345678');
  });

  it('muestra la ficha del cliente como lista de definiciones y "Cambiar cliente" vuelve a la búsqueda vacía', async () => {
    const { fixture, el, cmp } = render();
    cmp.searchForm.controls.identification.setValue(client.identification);
    cmp.search();
    t.backend.expectOne(`/api/clients/by-identification/${client.identification}`).flush(client);
    expectPath(t.backend, '/api/contracts').flush(paged([]));
    await fixture.whenStable();

    expect(el.querySelector('.nm')?.textContent).toContain('Ana Pérez');
    expect([...el.querySelectorAll('dt')].map(d => d.textContent)).toContain('Correo');
    expect(el.querySelector('.avatar')?.textContent).toBe('AP');

    [...el.querySelectorAll('button')].find(b => b.textContent?.includes('Cambiar cliente'))!.click();
    await fixture.whenStable();
    expect(desk.client()).toBeNull();
    expect(cmp.searchForm.controls.identification.value).toBe('');
    expect(el.querySelector('#search-ident')).not.toBeNull();
  });
});
