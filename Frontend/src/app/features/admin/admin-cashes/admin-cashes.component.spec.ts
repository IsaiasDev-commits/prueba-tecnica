import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AdminCashesComponent } from './admin-cashes.component';

describe('AdminCashesComponent (operaciones con submission())', () => {
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    backend = TestBed.inject(HttpTestingController);
  });
  afterEach(() => backend.verify());

  const render = () => {
    const fixture = TestBed.createComponent(AdminCashesComponent);
    fixture.autoDetectChanges();
    backend.expectOne('/api/cashes').flush([]);
    const cmp = fixture.componentInstance;
    cmp.openForm(null);
    cmp.form.setValue({ cashDescription: 'Caja Norte', active: true });
    return { fixture, cmp };
  };

  it('un doble envío del formulario crea una sola caja y el botón queda deshabilitado mientras tanto', async () => {
    const { fixture, cmp } = render();
    cmp.save();
    cmp.save();
    await fixture.whenStable();
    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(button.disabled).toBe(true);

    backend.expectOne(r => r.method === 'POST' && r.url === '/api/cashes').flush({ cashId: 9, cashDescription: 'Caja Norte', active: true, users: [] });
    backend.expectOne(r => r.method === 'GET' && r.url === '/api/cashes').flush([]);
    expect(cmp.open()).toBe(false);
  });

  it('los errores de validación del servidor se muestran en el campo y el formulario sigue abierto', () => {
    const { cmp } = render();
    cmp.save();
    backend.expectOne(r => r.method === 'POST' && r.url === '/api/cashes').flush(
      { status: 409, title: 'Conflicto', errors: { CashDescription: ['Ya existe una caja con esa descripción.'] } },
      { status: 409, statusText: 'Conflict' });

    expect(cmp.form.controls.cashDescription.errors?.['server']).toBe('Ya existe una caja con esa descripción.');
    expect(cmp.open()).toBe(true);
    expect(cmp.submitting.active()).toBe(false);
  });
});
