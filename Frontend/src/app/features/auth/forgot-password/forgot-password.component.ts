import { Component, inject } from '@angular/core';
import { FormBuilder, Validators, ReactiveFormsModule } from '@angular/forms';
import { AuthService } from '../../../core/services/auth.service';
import { AppValidators } from '../../../shared/validators/app-validators';
import { AuthShellComponent } from '../auth-shell/auth-shell.component';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { RouterLink } from '@angular/router';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';

@Component({
  selector: 'app-forgot-password',
  templateUrl: './forgot-password.component.html',
  imports: [
    AuthShellComponent,
    IconComponent,
    RouterLink,
    ReactiveFormsModule,
    FieldErrorComponent,
  ],
})
export class ForgotPasswordComponent {
  private fb = inject(FormBuilder);
  private auth = inject(AuthService);
  busy = false;
  sent = '';
  form = this.fb.nonNullable.group({ email: ['', [Validators.required, AppValidators.email, Validators.maxLength(100)]] });

  submit(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.busy = true;
    this.auth.forgotPassword(this.form.getRawValue().email.trim()).subscribe({
      next: res => { this.busy = false; this.sent = res.message; },
      error: () => { this.busy = false; },
    });
  }
}
