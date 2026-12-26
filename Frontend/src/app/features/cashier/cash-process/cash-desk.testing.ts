// Datos y dobles de prueba de las specs del puesto de caja (sin dependencias de Vitest: también lo compila tsconfig.app).
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ContractStatus, TurnStatus } from '../../../core/constants/statuses';
import { CashSession, CashSessionSummary, Client, Contract, InternetService, MethodPayment, PagedResult, Turn } from '../../../core/models/models';
import { AuthService } from '../../../core/services/auth.service';
import { ToastService } from '../../../core/services/toast.service';
import { ConfirmService } from '../../../shared/services/confirm.service';
import { CashDeskFacade } from './cash-desk.facade';

export const ME = 'cajero1';

export const session: CashSession = {
  cashSessionId: 9, cashId: 1, cashDescription: 'Caja 1', userId: 5, startDate: '2026-12-15T13:00:00Z', openingAmount: 20,
};

/** Arqueo previo de `session`: fondo 20, 25,50 cobrados en efectivo y 40 con tarjeta. */
export const summary = (over: Partial<CashSessionSummary> = {}): CashSessionSummary => ({
  cashSessionId: 9, cashId: 1, cashDescription: 'Caja 1', userId: 5, username: ME, fullName: 'Cajero Uno',
  startDate: '2026-12-15T13:00:00Z', endDate: null, status: 'open', openingAmount: 20, expectedCash: 45.5,
  declaredCash: null, difference: null, closeNote: null, paymentsCount: 2, paymentsTotal: 65.5,
  byMethod: [
    { methodPaymentId: 1, description: 'Efectivo', count: 1, amount: 25.5 },
    { methodPaymentId: 2, description: 'Tarjeta', count: 1, amount: 40 },
  ],
  ...over,
});

export const turn = (over: Partial<Turn> = {}): Turn => ({
  turnId: 100, description: 'AC0001', date: '2026-12-15', turnDate: '2026-12-15T13:05:00Z', cashId: 1, cashDescription: 'Caja 1',
  userGestorId: 2, gestorUsername: 'gestor1', attentionTypeId: 'AC', attentionTypeDescription: 'Atención al cliente',
  statusId: TurnStatus.Pending, statusDescription: 'Pendiente', userCashierId: null, cashierUsername: null, calledAt: null, attendedAt: null,
  ...over,
} as Turn);

/** Turno que el cajero de la prueba está atendiendo. */
export const inAttention = (over: Partial<Turn> = {}): Turn =>
  turn({ statusId: TurnStatus.InAttention, statusDescription: 'En atención', cashierUsername: ME, userCashierId: 5, calledAt: '2026-12-15T13:10:00Z', ...over });

export const client: Client = {
  clientId: 7, name: 'Ana', lastName: 'Pérez', identification: '0912345678', email: 'ana@correo.ec', phoneNumber: '0991234567',
  address: 'Av. Principal 123 y Secundaria', referenceAddress: 'Frente al parque central', active: true, creationDate: '2026-01-01',
};

export const contract = (over: Partial<Contract> = {}): Contract => ({
  contractId: 50, startDate: '2026-01-01', endDate: '2026-12-31', serviceId: 1, serviceName: 'Hogar 100', speedMbps: 100, price: 25,
  statusId: ContractStatus.Current, statusDescription: 'Vigente', clientId: 7, clientName: 'Ana Pérez', clientIdentification: '0912345678',
  methodPaymentId: 1, methodPaymentDescription: 'Efectivo', previousContractId: null, creationDate: '2026-01-01',
  ...over,
} as Contract);

export const services: InternetService[] = [
  { serviceId: 1, serviceName: 'Hogar 100', serviceDescription: '', speedMbps: 100, price: 25, active: true, devices: [] },
  { serviceId: 2, serviceName: 'Hogar 300', serviceDescription: '', speedMbps: 300, price: 40, active: true, devices: [] },
];
export const methods: MethodPayment[] = [{ methodPaymentId: 1, description: 'Efectivo' }, { methodPaymentId: 2, description: 'Tarjeta' }];

export const paged = <T>(items: T[]): PagedResult<T> => ({ items, page: 1, pageSize: 100, totalCount: items.length });

/** Doble de ToastService que registra los avisos. */
export class FakeToast {
  readonly shown: { kind: string; message: string }[] = [];
  success(message: string): void { this.shown.push({ kind: 'success', message }); }
  info(message: string): void { this.shown.push({ kind: 'info', message }); }
  warning(message: string): void { this.shown.push({ kind: 'warning', message }); }
  error(message: string): void { this.shown.push({ kind: 'error', message }); }
}

/** Doble de ConfirmService: responde siempre `answer` y guarda los títulos preguntados. */
export class FakeConfirm {
  answer = true;
  readonly asked: string[] = [];
  ask(options: { title: string }): Promise<boolean> { this.asked.push(options.title); return Promise.resolve(this.answer); }
}

export interface DeskTestBed { backend: HttpTestingController; toast: FakeToast; confirm: FakeConfirm }

/** Configura TestBed con HTTP de prueba, la fachada y dobles de avisos, confirmación y sesión. */
export function setupDeskTestBed(extraProviders: unknown[] = []): DeskTestBed {
  const toast = new FakeToast(), confirm = new FakeConfirm();
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(), provideHttpClientTesting(), CashDeskFacade,
      { provide: ToastService, useValue: toast },
      { provide: ConfirmService, useValue: confirm },
      { provide: AuthService, useValue: { user: signal({ username: ME }) } },
      ...(extraProviders as never[]),
    ],
  });
  return { backend: TestBed.inject(HttpTestingController), toast, confirm };
}

const byPath = (path: string) => (r: { url: string }) => r.url === path;

/** Responde las peticiones de `init()`: catálogos, sesión de caja y (si hay sesión) la cola; si no, las cajas del cajero. */
export function flushStartup(backend: HttpTestingController, open: CashSession | null, queue: Turn[] = []): void {
  backend.expectOne(byPath('/api/services')).flush(services);
  backend.expectOne(byPath('/api/method-payments')).flush(methods);
  backend.expectOne(byPath('/api/cashes/session')).flush(open);
  if (open) backend.expectOne(byPath(`/api/turns/queue/${open.cashId}`)).flush(queue);
  else backend.expectOne(byPath('/api/cashes/mine')).flush([]);
}

export function expectPath(backend: HttpTestingController, path: string, method = 'GET'): TestRequest {
  return backend.expectOne(r => r.url === path && r.method === method);
}

/** Caja abierta con un turno en atención y, si `withClient`, el cliente seleccionado con un contrato vigente. */
export function prepareAttention(backend: HttpTestingController, desk: CashDeskFacade, withClient = true): void {
  desk.init();
  flushStartup(backend, session, [inAttention(), turn({ turnId: 101, description: 'AC0002' })]);
  expectPath(backend, '/api/attentions').flush(paged([]));
  if (!withClient) return;
  desk.findClient(client.identification);
  backend.expectOne(`/api/clients/by-identification/${client.identification}`).flush(client);
  expectPath(backend, '/api/contracts').flush(paged([contract()]));
}
