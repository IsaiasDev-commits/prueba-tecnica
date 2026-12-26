import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuditLog } from '../../../core/models/models';
import { restoreBrowserZone, setBrowserZone } from '../../../shared/utils/browser-zone.testing';
import { AdminAuditComponent, actionLabel, prettyDetails, toUtcRange } from './admin-audit.component';

const log = (over: Partial<AuditLog> = {}): AuditLog => ({
  id: 7, occurredAt: '2026-12-15T15:00:00Z', userId: 1, username: 'admin2025', action: 'cash.close', entityType: 'CashSession',
  entityId: '42', details: '{"expected":20,"declared":19.5}', ipAddress: '10.0.0.1', correlationId: 'abc', ...over,
});

describe('AdminAuditComponent', () => {
  let backend: HttpTestingController;

  beforeEach(() => {
    // Navegador en la zona del negocio: la medianoche local de las expectativas es la de Ecuador en cualquier equipo
    // (en CI el proceso está en UTC). Otras zonas del navegador se prueban aparte.
    setBrowserZone('America/Guayaquil');
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    backend = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    backend.verify();
    restoreBrowserZone();
  });

  it.each(['UTC', 'America/Argentina/Buenos_Aires'])('con el navegador en %s, el rango usa los días de Ecuador', zone => {
    setBrowserZone(zone);
    expect(toUtcRange('2026-12-01', '2026-12-15')).toEqual({ from: '2026-12-01T05:00:00.000Z', to: '2026-12-16T05:00:00.000Z' });
    expect(toUtcRange('2026-12-31', '2026-12-31')).toEqual({ from: '2026-12-31T05:00:00.000Z', to: '2027-01-01T05:00:00.000Z' });
  });

  it('traduce acciones conocidas, convierte el rango a UTC y formatea el JSON', () => {
    expect(actionLabel('cash.close')).toBe('Cierre de caja (arqueo)');
    expect(actionLabel('otra.accion')).toBe('otra.accion');
    const r = toUtcRange('2026-12-01', '2026-12-15');
    expect(new Date(r.from!).getTime()).toBe(new Date('2026-12-01T00:00:00').getTime());
    expect(new Date(r.to!).getTime()).toBe(new Date('2026-12-16T00:00:00').getTime());
    expect(toUtcRange(null, null)).toEqual({ from: null, to: null });
    expect(prettyDetails('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(prettyDetails('no-json')).toBe('no-json');
  });

  it('lista la auditoría, filtra por acción y sigue una entidad desde el detalle', () => {
    const fixture = TestBed.createComponent(AdminAuditComponent);
    fixture.detectChanges();
    backend.expectOne('/api/audit/actions').flush(['create', 'cash.close']);
    const first = backend.expectOne(r => r.url === '/api/audit');
    expect(first.request.params.get('from')).toBeTruthy();
    expect(first.request.params.has('action')).toBe(false);
    first.flush({ items: [log()], page: 1, pageSize: 20, totalCount: 1 });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('tbody tr')?.textContent).toContain('Cierre de caja (arqueo)');
    expect([...el.querySelectorAll('#au-action option')].map(o => o.textContent?.trim())).toEqual(['Todas', 'Alta de registro', 'Cierre de caja (arqueo)']);

    const c = fixture.componentInstance;
    c.filter.patchValue({ action: 'cash.close' });
    c.search();
    const filtered = backend.expectOne(r => r.url === '/api/audit');
    expect(filtered.request.params.get('action')).toBe('cash.close');
    filtered.flush({ items: [log()], page: 1, pageSize: 20, totalCount: 1 });

    c.viewing.set(log());
    fixture.detectChanges();
    expect(document.querySelector('#audit-details')?.textContent).toContain('"declared": 19.5');
    c.followEntity(log());
    const followed = backend.expectOne(r => r.url === '/api/audit');
    expect(followed.request.params.get('entityType')).toBe('CashSession');
    expect(followed.request.params.get('entityId')).toBe('42');
    expect(followed.request.params.has('from')).toBe(false);
    expect(followed.request.params.has('action')).toBe(false);
    followed.flush({ items: [], page: 1, pageSize: 20, totalCount: 0 });
    expect(c.viewing()).toBeNull();
  });
});
