import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ManagerTurnsComponent } from './manager-turns.component';

describe('ManagerTurnsComponent (catálogos con estado de error)', () => {
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    backend = TestBed.inject(HttpTestingController);
  });
  afterEach(() => backend.verify());

  it('si un catálogo no carga lo avisa con un reintento que vuelve a pedirlos', async () => {
    const fixture = TestBed.createComponent(ManagerTurnsComponent);
    fixture.autoDetectChanges();
    backend.expectOne('/api/cashes').flush(null, { status: 500, statusText: 'Error' });
    backend.expectOne('/api/attention-types').flush([]);
    backend.expectOne('/api/catalogs/attention-statuses').flush([]);
    backend.expectOne(r => r.url === '/api/turns').flush({ items: [], page: 1, pageSize: 20, totalCount: 0 });
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    const alert = el.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('No se pudieron cargar las cajas');
    alert!.querySelector('button')!.click();

    backend.expectOne('/api/cashes').flush([{ cashId: 1, cashDescription: 'Caja 1', active: true, users: [{ userId: 2 }] }]);
    backend.expectOne('/api/attention-types').flush([]);
    backend.expectOne('/api/catalogs/attention-statuses').flush([]);
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(fixture.componentInstance.activeCashes()).toHaveLength(1);
  });
});
