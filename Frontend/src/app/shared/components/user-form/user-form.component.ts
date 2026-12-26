import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, inject } from '@angular/core';
import { FormBuilder, Validators, ReactiveFormsModule } from '@angular/forms';
import { ROLE_IDS, User } from '../../../core/models/models';
import { uniqueId } from '../../utils/unique-id';
import { AppValidators } from '../../validators/app-validators';
import { FieldErrorComponent } from '../field-error/field-error.component';

/** Formulario de creación / edición de usuarios Gestor y Cajero. */
@Component({
  selector: 'app-user-form',
  templateUrl: './user-form.component.html',
  imports: [ReactiveFormsModule, FieldErrorComponent],
})
export class UserFormComponent implements OnChanges {
  @Input() user: User | null = null;
  @Input() busy = false;
  @Output() saved = new EventEmitter<{ username: string; fullName: string; email: string; password: string; rolId: number }>();
  @Output() cancelled = new EventEmitter<void>();

  private fb = inject(FormBuilder);
  readonly roleIds = ROLE_IDS;
  readonly id = `${uniqueId('uf')}-`;
  form = this.build();

  /** Solo un cambio de usuario reinicia el formulario: `busy` cambia en cada envío y no debe borrar lo escrito. */
  ngOnChanges(changes: SimpleChanges): void {
    if (changes['user']) this.reset();
  }

  /** Vuelve al estado inicial (vacío o con los datos de `user`), p. ej. tras registrar un usuario. */
  reset(): void {
    this.form = this.build();
    if (this.user) {
      this.form.patchValue({ username: this.user.username, fullName: this.user.fullName, email: this.user.email, rolId: this.user.rolId });
    }
  }

  invalid(name: string): boolean {
    const c = this.form.get(name);
    return !!c && c.invalid && (c.touched || c.dirty);
  }

  submit(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    this.saved.emit({ username: v.username.trim(), fullName: v.fullName.trim(), email: v.email.trim(), password: v.password, rolId: v.rolId });
  }

  private build() {
    const passwordValidators = this.user
      ? [AppValidators.password]
      : [Validators.required, AppValidators.password];
    return this.fb.nonNullable.group({
      username: ['', [Validators.required, AppValidators.username]],
      fullName: ['', [AppValidators.requiredTrim, Validators.maxLength(100)]],
      email: ['', [Validators.required, AppValidators.email, Validators.maxLength(100)]],
      password: ['', passwordValidators],
      rolId: [ROLE_IDS.cashier, [Validators.required]],
    });
  }
}
