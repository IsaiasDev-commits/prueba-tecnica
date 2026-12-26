import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { FormBuilder, Validators, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { AppValidators } from '../../../shared/validators/app-validators';
import { apiErrorMessage } from '../../../core/http/api-error';
import { AuthShellComponent } from '../auth-shell/auth-shell.component';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';

@Component({
  selector: 'app-login',
  templateUrl: './login.component.html',
  imports: [
    AuthShellComponent,
    IconComponent,
    ReactiveFormsModule,
    FieldErrorComponent,
    RouterLink,
  ],
})
export class LoginComponent {
  private fb = inject(FormBuilder);
  private auth = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);

  showPassword = false;
  busy = false;
  error = '';
  form = this.fb.nonNullable.group({
    username: ['', [AppValidators.requiredTrim, Validators.maxLength(120)]],
    password: ['', [Validators.required, Validators.maxLength(30)]],
  });

  invalid(name: 'username' | 'password'): boolean {
    const c = this.form.controls[name];
    return c.invalid && (c.touched || c.dirty);
  }

  submit(): void {
    // Validación previa: no se consume el servicio si faltan datos
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.busy = true;
    this.error = '';
    const { username, password } = this.form.getRawValue();
    this.auth.login(username.trim(), password).subscribe({
      next: () => {
        const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
        this.router.navigateByUrl(returnUrl && returnUrl.startsWith('/') ? returnUrl : '/home');
      },
      error: (err: HttpErrorResponse) => {
        this.busy = false;
        this.error = apiErrorMessage(err) ?? 'No se pudo iniciar sesión.';
      },
    });
  }
}
