import { Injectable, inject, signal } from '@angular/core';
import { AttentionsApi, ContractsApi, PaymentsApi } from '../../../../core/api';
import { Payment } from '../../../../core/models/models';
import { ConfirmService } from '../../../../shared/services/confirm.service';
import { submission } from '../../../../shared/state/submission';
import { receiptFileName, saveBlob } from '../../../../shared/utils/download';
import { IdempotencyKeys } from '../../../../shared/utils/idempotency';
import { CashDeskFacade } from '../cash-desk.facade';

export interface HireValues { serviceId: number; methodPaymentId: number; termMonths: number }
export interface PaymentValues { contractId: number; amount: number | null; methodPaymentId: number | null; reference: string | null }

/**
 * Operaciones sobre el cliente del turno (contratar, pagar, cambiar servicio o forma de pago, cancelar y registrar
 * una atención). Se provee en CashOperationsComponent: vive mientras se atiende a un cliente, así que la clave de
 * idempotencia de un pago pendiente nunca pasa a otro cliente.
 *
 * Comparte con CashDeskFacade la guarda de envío (una operación de caja a la vez) y el turno y cliente actuales.
 * `onDone` devuelve el control al formulario para que se limpie solo si la operación terminó bien.
 */
@Injectable()
export class CashOperationsFacade {
  private readonly desk = inject(CashDeskFacade);
  private readonly contractsApi = inject(ContractsApi);
  private readonly paymentsApi = inject(PaymentsApi);
  private readonly attentionsApi = inject(AttentionsApi);
  private readonly confirm = inject(ConfirmService);
  private readonly paymentKeys = new IdempotencyKeys();
  /** Último pago registrado con este cliente: se ofrece su comprobante. */
  readonly lastPayment = signal<Payment | null>(null);
  /** Descarga del comprobante, independiente de la guarda de operaciones (no bloquea la caja). */
  readonly downloading = submission();

  private done(message: string, onDone: () => void): void {
    onDone();
    this.desk.completed(message);
  }

  hire(v: HireValues, onDone: () => void): void {
    const t = this.desk.current(), c = this.desk.client();
    if (!t || !c) return;
    this.desk.submitting.run(this.contractsApi.create({ turnId: t.turnId, clientId: c.clientId, ...v }),
      k => this.done(`Contrato #${k.contractId} creado.`, onDone));
  }

  pay(v: PaymentValues, onDone: () => void): void {
    const t = this.desk.current();
    if (!t) return;
    const body = { turnId: t.turnId, ...v };
    // Si la respuesta se pierde y el cajero reintenta el mismo cobro, la misma clave evita el pago duplicado.
    this.desk.submitting.run(this.paymentsApi.create(body, this.paymentKeys.keyFor(body)), p => {
      this.paymentKeys.done();
      this.lastPayment.set(p);
      this.done(`Pago de ${p.amount.toFixed(2)} USD registrado.`, onDone);
    });
  }

  /** Descarga el comprobante en PDF del pago. */
  downloadReceipt(p: Payment): void {
    this.downloading.run(this.paymentsApi.receipt(p.paymentId), blob => saveBlob(blob, receiptFileName(p.paymentId)));
  }

  async changeService(contractId: number, newServiceId: number, onDone: () => void): Promise<void> {
    const t = this.desk.current();
    if (!t) return;
    const target = this.desk.services.value().find(s => s.serviceId === newServiceId);
    const ok = await this.confirm.ask({
      title: 'Cambiar servicio', message: `El contrato N.º ${contractId} quedará sustituido y se creará uno nuevo con ${target?.serviceName ?? 'el plan seleccionado'}.`,
      confirmText: 'Cambiar servicio', tone: 'primary',
    });
    if (!ok) return;
    this.desk.submitting.run(this.contractsApi.changeService(contractId, t.turnId, newServiceId),
      k => this.done(`Servicio cambiado. Nuevo contrato #${k.contractId} en renovación.`, onDone));
  }

  changeMethod(contractId: number, methodPaymentId: number, onDone: () => void): void {
    const t = this.desk.current();
    if (!t) return;
    this.desk.submitting.run(this.contractsApi.changePaymentMethod(contractId, t.turnId, methodPaymentId),
      () => this.done('Forma de pago actualizada.', onDone));
  }

  async cancelContract(contractId: number, reason: string | null, onDone: () => void): Promise<void> {
    const t = this.desk.current();
    if (!t) return;
    const ok = await this.confirm.ask({
      title: 'Cancelar contrato', message: `El contrato N.º ${contractId} pasará a Cancelado y su fecha de fin será hoy. Esta operación no se puede deshacer.`,
      confirmText: 'Cancelar contrato', cancelText: 'Volver', tone: 'danger',
    });
    if (!ok) return;
    this.desk.submitting.run(this.contractsApi.cancel(contractId, t.turnId, reason),
      () => this.done('Contrato cancelado.', onDone));
  }

  registerAttention(detail: string, onDone: () => void): void {
    const t = this.desk.current(), c = this.desk.client();
    if (!t || !c) return;
    this.desk.submitting.run(this.attentionsApi.create({ turnId: t.turnId, clientId: c.clientId, detail }),
      () => this.done('Atención registrada.', onDone));
  }
}
