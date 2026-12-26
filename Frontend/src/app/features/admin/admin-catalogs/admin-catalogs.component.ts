import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { submission } from '../../../shared/state/submission';
import { FormBuilder, Validators, ReactiveFormsModule, FormsModule } from '@angular/forms';
import { CatalogItem, MethodPayment } from '../../../core/models/models';
import { CatalogsApi } from '../../../core/api';
import { ToastService } from '../../../core/services/toast.service';
import { ConfirmService } from '../../../shared/services/confirm.service';
import { AppValidators } from '../../../shared/validators/app-validators';
import { loadable } from '../../../shared/state/loadable';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';

@Component({
  selector: 'app-admin-catalogs',
  templateUrl: './admin-catalogs.component.html',
  // Una descripción larga sin espacios (hasta 50 caracteres) no debe ensanchar la tabla en móvil: solo parte esas palabras.
  styleUrl: './admin-catalogs.component.scss',
  imports: [
    ReactiveFormsModule,
    FormsModule,
    LoadStateComponent,
    FieldErrorComponent,
  ],
})
export class AdminCatalogsComponent implements OnInit {
  private api = inject(CatalogsApi);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  /** Guarda de envío: una operación a la vez; los errores los notifica el interceptor. */
  readonly submitting = submission();
  private fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  readonly methodsState = loadable<MethodPayment[]>([]);
  readonly methods = this.methodsState.value;
  readonly typesState = loadable<CatalogItem[]>([]);
  readonly types = this.typesState.value;
  editingMethod: number | null = null;
  editingType: string | null = null;
  editText = '';
  methodForm = this.fb.nonNullable.group({ description: ['', [AppValidators.requiredTrim, Validators.maxLength(50)]] });
  typeForm = this.fb.nonNullable.group({
    code: ['', [Validators.required, AppValidators.attentionType]],
    description: ['', [AppValidators.requiredTrim, Validators.maxLength(100)]],
  });

  ngOnInit(): void {
    this.loadMethods();
    this.loadTypes();
    this.typeForm.controls.code.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(v => {
      if (v !== v.toUpperCase()) this.typeForm.controls.code.setValue(v.toUpperCase(), { emitEvent: false });
    });
  }

  loadMethods(): void { this.methodsState.load(this.api.methodPayments()); }
  loadTypes(): void { this.typesState.load(this.api.attentionTypes()); }

  addMethod(): void {
    this.submitting.run(this.api.createMethodPayment(this.methodForm.getRawValue().description.trim()), () => {
      this.toast.success('Forma de pago creada.');
      this.methodForm.reset();
      this.loadMethods();
    });
  }

  saveMethod(m: MethodPayment): void {
    const description = this.editText.trim();
    if (!description) { this.toast.warning('La descripción es obligatoria.'); return; }
    if (description === m.description) { this.editingMethod = null; return; }
    this.submitting.run(this.api.updateMethodPayment(m.methodPaymentId, description), () => {
      this.toast.success('Actualizado.');
      this.editingMethod = null;
      this.loadMethods();
    });
  }

  async removeMethod(m: MethodPayment): Promise<void> {
    if (!(await this.confirm.ask({ title: 'Eliminar forma de pago', message: `Se eliminará «${m.description}». No es posible si está en uso por contratos vigentes.`, confirmText: 'Eliminar', tone: 'danger' }))) return;
    this.submitting.run(this.api.deleteMethodPayment(m.methodPaymentId), () => { this.toast.success('Eliminado.'); this.loadMethods(); });
  }

  addType(): void {
    const v = this.typeForm.getRawValue();
    this.submitting.run(this.api.createAttentionType(v.code.toUpperCase(), v.description.trim()), () => {
      this.toast.success('Tipo de atención creado.');
      this.typeForm.reset();
      this.loadTypes();
    });
  }

  saveType(t: CatalogItem): void {
    const description = this.editText.trim();
    if (!description) { this.toast.warning('La descripción es obligatoria.'); return; }
    if (description === t.description) { this.editingType = null; return; }
    this.submitting.run(this.api.updateAttentionType(t.id, description), () => {
      this.toast.success('Actualizado.');
      this.editingType = null;
      this.loadTypes();
    });
  }

  async removeType(t: CatalogItem): Promise<void> {
    if (!(await this.confirm.ask({ title: 'Eliminar tipo de atención', message: `Se eliminará el tipo ${t.id} – ${t.description}.`, confirmText: 'Eliminar', tone: 'danger' }))) return;
    this.submitting.run(this.api.deleteAttentionType(t.id), () => { this.toast.success('Eliminado.'); this.loadTypes(); });
  }
}
