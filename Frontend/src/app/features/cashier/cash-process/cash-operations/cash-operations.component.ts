import { CurrencyPipe } from '@angular/common';
import { Component, ElementRef, computed, inject, signal, viewChildren } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { InternetService } from '../../../../core/models/models';
import { FieldErrorComponent } from '../../../../shared/components/field-error/field-error.component';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { AppValidators } from '../../../../shared/validators/app-validators';
import { CashDeskFacade } from '../cash-desk.facade';
import { CashOperationsFacade } from './cash-operations.facade';

export type CashProcess = 'hire' | 'payment' | 'service' | 'method' | 'cancel' | 'attention';

export const CASH_PROCESSES: readonly { key: CashProcess; label: string }[] = [
  { key: 'hire', label: 'Contratar' },
  { key: 'payment', label: 'Pago' },
  { key: 'service', label: 'Cambio de servicio' },
  { key: 'method', label: 'Forma de pago' },
  { key: 'cancel', label: 'Cancelación' },
  { key: 'attention', label: 'Atención general' },
];

/**
 * Operaciones sobre el cliente del turno, en pestañas (patrón WAI-ARIA Tabs: flechas, Inicio y Fin).
 * Cada formulario valida en el cliente y delega la operación en CashOperationsFacade, que lo limpia al terminar.
 */
@Component({
  selector: 'app-cash-operations',
  templateUrl: './cash-operations.component.html',
  providers: [CashOperationsFacade],
  imports: [ReactiveFormsModule, FieldErrorComponent, IconComponent, CurrencyPipe],
})
export class CashOperationsComponent {
  protected readonly desk = inject(CashDeskFacade);
  protected readonly ops = inject(CashOperationsFacade);
  private readonly fb = inject(FormBuilder);
  private readonly tabs = viewChildren<ElementRef<HTMLButtonElement>>('tab');
  readonly processes = CASH_PROCESSES;
  readonly process = signal<CashProcess>('hire');

  readonly hireForm = this.fb.group({
    serviceId: [null as number | null, Validators.required],
    methodPaymentId: [null as number | null, Validators.required],
    termMonths: [12 as number | null, [Validators.required, Validators.min(1), Validators.max(60)]],
  });
  readonly paymentForm = this.fb.group({
    contractId: [null as number | null, Validators.required],
    amount: [null as number | null, [Validators.required, Validators.min(0.01)]],
    methodPaymentId: [null as number | null],
    reference: [''],
  });
  readonly serviceForm = this.fb.group({ contractId: [null as number | null, Validators.required], newServiceId: [null as number | null, Validators.required] });
  readonly methodForm = this.fb.group({ contractId: [null as number | null, Validators.required], methodPaymentId: [null as number | null, Validators.required] });
  readonly cancelForm = this.fb.group({ contractId: [null as number | null, Validators.required], reason: [''] });
  readonly attentionForm = this.fb.nonNullable.group({ detail: ['', [AppValidators.requiredTrim, Validators.maxLength(500)]] });

  // valueChanges convertidos en signals: la suscripción termina con el componente.
  private readonly hireServiceId = toSignal(this.hireForm.controls.serviceId.valueChanges, { initialValue: null });
  private readonly changeContractId = toSignal(this.serviceForm.controls.contractId.valueChanges, { initialValue: null });
  readonly selectedService = computed(() => this.desk.services.value().find(s => s.serviceId === this.hireServiceId()) ?? null);
  /** Para el cambio de servicio solo se ofrecen planes de otra velocidad. */
  readonly changeOptions = computed(() => {
    const contract = this.desk.contracts.value().find(c => c.contractId === this.changeContractId());
    return this.desk.services.value().filter(s => !contract || s.speedMbps !== contract.speedMbps);
  });

  constructor() {
    // Al cambiar el contrato, el plan elegido puede dejar de ser válido (misma velocidad): se vuelve a pedir.
    this.serviceForm.controls.contractId.valueChanges.pipe(takeUntilDestroyed())
      .subscribe(() => this.serviceForm.controls.newServiceId.setValue(null));
  }

  select(key: CashProcess): void { this.process.set(key); }

  /** Teclado de la lista de pestañas: flechas izquierda/derecha (circulares), Inicio y Fin. */
  onTabKey(event: KeyboardEvent, index: number): void {
    const last = this.processes.length - 1;
    const target = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    this.select(this.processes[target].key);
    this.tabs()[target]?.nativeElement.focus();
  }

  deviceNames(s: InternetService): string { return s.devices.map(d => d.deviceName).join(', '); }

  /** Al elegir el contrato a pagar se propone su precio mensual. */
  suggestAmount(): void {
    const k = this.desk.contracts.value().find(c => c.contractId === this.paymentForm.controls.contractId.value);
    if (k) this.paymentForm.controls.amount.setValue(k.price);
  }

  hire(): void {
    this.hireForm.markAllAsTouched();
    if (this.hireForm.invalid) return;
    const v = this.hireForm.getRawValue();
    this.ops.hire({ serviceId: v.serviceId!, methodPaymentId: v.methodPaymentId!, termMonths: v.termMonths! },
      () => this.hireForm.reset({ serviceId: null, methodPaymentId: null, termMonths: 12 }));
  }

  pay(): void {
    this.paymentForm.markAllAsTouched();
    if (this.paymentForm.invalid) return;
    const v = this.paymentForm.getRawValue();
    this.ops.pay({ contractId: v.contractId!, amount: v.amount, methodPaymentId: v.methodPaymentId, reference: v.reference?.trim() || null },
      () => this.paymentForm.reset({ contractId: null, amount: null, methodPaymentId: null, reference: '' }));
  }

  changeService(): void {
    this.serviceForm.markAllAsTouched();
    if (this.serviceForm.invalid) return;
    const v = this.serviceForm.getRawValue();
    void this.ops.changeService(v.contractId!, v.newServiceId!, () => this.serviceForm.reset());
  }

  changeMethod(): void {
    this.methodForm.markAllAsTouched();
    if (this.methodForm.invalid) return;
    const v = this.methodForm.getRawValue();
    this.ops.changeMethod(v.contractId!, v.methodPaymentId!, () => this.methodForm.reset());
  }

  cancelContract(): void {
    this.cancelForm.markAllAsTouched();
    if (this.cancelForm.invalid) return;
    const v = this.cancelForm.getRawValue();
    void this.ops.cancelContract(v.contractId!, v.reason?.trim() || null, () => this.cancelForm.reset({ contractId: null, reason: '' }));
  }

  registerAttention(): void {
    this.attentionForm.markAllAsTouched();
    if (this.attentionForm.invalid) return;
    this.ops.registerAttention(this.attentionForm.getRawValue().detail.trim(), () => this.attentionForm.reset());
  }
}
