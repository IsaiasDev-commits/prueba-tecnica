import { HttpErrorResponse } from '@angular/common/http';
import { formatCurrency } from '@angular/common';
import { DestroyRef, Injectable, LOCALE_ID, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, interval } from 'rxjs';
import { TurnStatus, isActiveContract } from '../../../core/constants/statuses';
import { apiErrorMessage } from '../../../core/http/api-error';
import {
  Attention, Cash, CashSession, CashSessionSummary, Client, ClientRequest, CloseCashRequest, Contract, InternetService, MethodPayment, Turn,
} from '../../../core/models/models';
import { AttentionsApi, CashesApi, CatalogsApi, ClientsApi, ContractsApi, ServicesApi, TurnsApi } from '../../../core/api';
import { AuthService } from '../../../core/services/auth.service';
import { ToastService } from '../../../core/services/toast.service';
import { ConfirmService } from '../../../shared/services/confirm.service';
import { loadable } from '../../../shared/state/loadable';
import { allPages } from '../../../shared/state/server-page';
import { submission } from '../../../shared/state/submission';

/** Cada cuánto se refresca la cola de la caja abierta (en segundo plano, sin indicador de carga). */
export const QUEUE_REFRESH_MS = 20_000;

/**
 * Estado y casos de uso del puesto de caja: sesión de caja, cola de turnos, cliente atendido, sus contratos y las
 * atenciones del turno. Se provee en CashProcessComponent, así que cada visita a la pantalla tiene su propia
 * instancia y todas las suscripciones (cargas, operaciones y refresco de la cola) terminan al salir de ella.
 *
 * Los componentes hijos solo presentan datos y formularios. Las operaciones sobre los contratos del cliente están
 * en CashOperationsFacade.
 */
@Injectable()
export class CashDeskFacade {
  private readonly cashesApi = inject(CashesApi);
  private readonly turnsApi = inject(TurnsApi);
  private readonly clientsApi = inject(ClientsApi);
  private readonly contractsApi = inject(ContractsApi);
  private readonly attentionsApi = inject(AttentionsApi);
  private readonly servicesApi = inject(ServicesApi);
  private readonly catalogs = inject(CatalogsApi);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly locale = inject(LOCALE_ID);
  private refresh?: Subscription;

  readonly me = computed(() => this.auth.user()?.username ?? '');
  /** Consulta inicial: ¿el cajero ya tiene una caja abierta? */
  readonly startup = loadable<CashSession | null>(null);
  readonly cashes = loadable<Cash[]>([]);
  /** Guarda de envío compartida: una sola operación de caja a la vez. */
  readonly submitting = submission();
  readonly session = signal<CashSession | null>(null);
  /** Caja elegida para abrir: el diálogo pide el fondo inicial. */
  readonly opening = signal<Cash | null>(null);
  /** Diálogo de cierre abierto, con el arqueo previo de la sesión. */
  readonly closing = signal(false);
  readonly closeSummary = loadable<CashSessionSummary | null>(null);

  readonly queue = loadable<Turn[]>([]);
  readonly current = computed(() => this.queue.value().find(t => t.statusId === TurnStatus.InAttention && t.cashierUsername === this.me()) ?? null);
  readonly pendingCount = computed(() => this.queue.value().filter(t => t.statusId === TurnStatus.Pending).length);

  readonly client = signal<Client | null>(null);
  readonly notFound = signal(false);
  readonly contracts = loadable<Contract[]>([]);
  readonly activeContracts = computed(() => this.contracts.value().filter(c => isActiveContract(c.statusId)));
  readonly attentions = loadable<Attention[]>([]);
  readonly services = loadable<InternetService[]>([]);
  readonly methods = loadable<MethodPayment[]>([]);

  /** Carga los catálogos de las operaciones y comprueba si hay una caja abierta. */
  init(): void {
    this.loadCatalogs();
    this.checkSession();
  }

  loadCatalogs(): void {
    this.services.load(this.servicesApi.list(true));
    this.methods.load(this.catalogs.methodPayments());
  }

  checkSession(): void {
    this.startup.load(this.cashesApi.session(), s => {
      if (s) this.startSession(s);
      else this.loadCashes();
    });
  }

  // ----- Caja -----
  loadCashes(): void { this.cashes.load(this.cashesApi.mine()); }

  beginOpen(c: Cash): void { this.opening.set(c); }

  openCash(c: Cash, openingAmount: number): void {
    this.submitting.run(this.cashesApi.open(c.cashId, openingAmount),
      s => { this.opening.set(null); this.toast.success(`${s.cashDescription} abierta.`); this.startSession(s); },
      () => this.loadCashes());
  }

  /** Abre el diálogo de cierre y calcula el arqueo previo: lo que debería haber en la caja ahora. */
  beginClose(): void {
    if (!this.session()) return;
    if (this.current()) {
      this.toast.warning('Finalice el turno en atención antes de cerrar la caja.');
      return;
    }
    this.closing.set(true);
    this.closeSummary.reset(null);
    this.closeSummary.load(this.cashesApi.sessionSummary());
  }

  /** Cierre con arqueo. Los errores por campo (p. ej. falta la observación) los aplica el diálogo con `onError`. */
  closeCash(body: CloseCashRequest, onError?: (error: unknown) => void): void {
    const s = this.session();
    if (!s) return;
    this.submitting.run(this.cashesApi.close(s.cashId, body), result => {
      this.closing.set(false);
      this.toast.success(this.countMessage(result), 'Caja cerrada');
      this.refresh?.unsubscribe();
      this.session.set(null);
      this.queue.reset([]);
      this.clearClient();
      this.attentions.reset([]);
      this.loadCashes();
    }, onError);
  }

  private countMessage(r: CashSessionSummary): string {
    const diff = r.difference ?? 0;
    if (diff === 0) return `Arqueo cuadrado: ${this.money(r.expectedCash)} en efectivo.`;
    return `Arqueo con ${diff < 0 ? 'faltante' : 'sobrante'} de ${this.money(Math.abs(diff))}. Quedó registrado con su observación.`;
  }

  private money(value: number): string { return formatCurrency(value, this.locale, '$', 'USD'); }

  private startSession(s: CashSession): void {
    this.session.set(s);
    this.loadQueue();
    this.refresh?.unsubscribe();
    this.refresh = interval(QUEUE_REFRESH_MS).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.loadQueue(true));
  }

  /** Recarga la cola; si cambió el turno en atención, recarga también su historial. */
  loadQueue(background = false): void {
    const s = this.session();
    if (!s) return;
    const previous = this.current()?.turnId;
    this.queue.load(this.turnsApi.queue(s.cashId, background), () => {
      const current = this.current();
      if (current && current.turnId !== previous) this.loadAttentions();
    });
  }

  // ----- Turnos -----
  call(t: Turn): void {
    this.submitting.run(this.turnsApi.call(t.turnId), () => {
      this.toast.info(`Atendiendo el turno ${t.description}.`);
      this.clearClient();
      this.loadQueue();
    });
  }

  finishTurn(t: Turn): void {
    this.submitting.run(this.turnsApi.finish(t.turnId), () => {
      this.toast.success(`Turno ${t.description} finalizado.`);
      this.endTurn();
    });
  }

  async cancelTurn(t: Turn): Promise<void> {
    const ok = await this.confirm.ask({
      title: 'Anular turno', message: `El turno ${t.description} se marcará como anulado porque el cliente no se presentó.`,
      confirmText: 'Anular turno', tone: 'warning',
    });
    if (!ok) return;
    this.submitting.run(this.turnsApi.cancel(t.turnId), () => {
      this.toast.warning(`Turno ${t.description} anulado.`);
      this.endTurn();
    });
  }

  private endTurn(): void {
    this.clearClient();
    this.attentions.reset([]);
    this.loadQueue();
  }

  // ----- Cliente -----
  /** Busca por identificación; un 404 no es un error sino la señal para registrar al cliente. */
  findClient(identification: string): void {
    this.notFound.set(false);
    this.submitting.run(this.clientsApi.byIdentification(identification), c => this.selectClient(c), e => {
      if (e instanceof HttpErrorResponse && e.status === 404) this.notFound.set(true);
      else this.toast.error((e instanceof HttpErrorResponse ? apiErrorMessage(e) : null) ?? 'No se pudo buscar el cliente.');
    });
  }

  /** Registra al cliente; los errores de validación del servidor se entregan al formulario con `onError`. */
  registerClient(body: ClientRequest, onError: (e: HttpErrorResponse) => void): void {
    this.submitting.run(this.clientsApi.create(body),
      c => { this.toast.success('Cliente registrado.'); this.selectClient(c); },
      e => { if (e instanceof HttpErrorResponse) onError(e); });
  }

  clearClient(): void {
    this.client.set(null);
    this.notFound.set(false);
    this.contracts.reset([]);
  }

  private selectClient(c: Client): void {
    this.client.set(c);
    this.notFound.set(false);
    if (!c.active) this.toast.warning('El cliente está inactivo; no podrá contratar ni registrar pagos.');
    this.loadContracts();
  }

  loadContracts(): void {
    const c = this.client();
    if (c) this.contracts.load(allPages((p, n) => this.contractsApi.list(c.clientId, null, p, n)));
  }

  loadAttentions(): void {
    const t = this.current();
    if (t) this.attentions.load(allPages((p, n) => this.attentionsApi.list(t.turnId, null, p, n)));
  }

  /** Tras una operación sobre el cliente: avisa y recarga sus contratos y el historial del turno. */
  completed(message: string): void {
    this.toast.success(message);
    this.loadContracts();
    this.loadAttentions();
  }
}
