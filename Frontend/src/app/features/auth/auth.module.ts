import { Component, Input, OnInit, inject } from '@angular/core';
import { NgModule } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule, Routes } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { AuthService, ToastService } from '../../core/services/core.services';
import { SharedModule } from '../../shared/shared.module';
import { AppValidators } from '../../shared/validators/app-validators';

const AUTH_SHELL_START = `
  <div class="auth-bg d-flex align-items-center justify-content-center p-3">
    <div class="card auth-card shadow-lg border-0">
      <div class="card-body p-4 p-md-5">
        <div class="text-center mb-4">
          <div class="auth-logo mx-auto mb-2"><i class="bi bi-wifi"></i></div>
          <h1 class="h4 fw-semibold mb-0">InternetCash</h1>
          <p class="text-muted small mb-0">Gestión de caja de servicios de internet</p>
        </div>`;
const AUTH_SHELL_END = `</div></div></div>`;

@Component({
  selector: 'app-login',
  standalone: false,
  template: AUTH_SHELL_START + `
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <div class="mb-3">
        <label class="form-label" for="username">Usuario o correo</label>
        <div class="input-group has-validation">
          <span class="input-group-text"><i class="bi bi-person"></i></span>
          <input id="username" class="form-control" formControlName="username" maxlength="120" autocomplete="username"
                 [class.is-invalid]="invalid('username')" />
        </div>
        <app-field-error [control]="form.controls.username" />
      </div>
      <div class="mb-2">
        <label class="form-label" for="password">Contraseña</label>
        <div class="input-group has-validation">
          <span class="input-group-text"><i class="bi bi-lock"></i></span>
          <input id="password" class="form-control" [type]="showPassword ? 'text' : 'password'" formControlName="password"
                 maxlength="30" autocomplete="current-password" [class.is-invalid]="invalid('password')" />
          <button class="btn btn-outline-secondary" type="button" (click)="showPassword = !showPassword" aria-label="Mostrar contraseña">
            <i class="bi" [ngClass]="showPassword ? 'bi-eye-slash' : 'bi-eye'"></i>
          </button>
        </div>
        <app-field-error [control]="form.controls.password" />
      </div>
      <div class="text-end mb-3">
        <a routerLink="/auth/forgot-password" class="small">¿Olvidó su contraseña?</a>
      </div>
      @if (error) { <div class="alert alert-danger py-2 small">{{ error }}</div> }
      <button type="submit" class="btn btn-primary w-100" [disabled]="busy">
        @if (busy) { <span class="spinner-border spinner-border-sm me-1"></span> }
        Ingresar
      </button>
    </form>` + AUTH_SHELL_END,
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
        this.error = err.error?.message ?? 'No se pudo iniciar sesión.';
      },
    });
  }
}

@Component({
  selector: 'app-forgot-password',
  standalone: false,
  template: AUTH_SHELL_START + `
    <h2 class="h6 mb-3">Recuperar contraseña</h2>
    @if (sent) {
      <div class="alert alert-success small">{{ sent }}</div>
      <a routerLink="/auth/login" class="btn btn-outline-primary w-100">Volver al inicio de sesión</a>
    } @else {
      <p class="small text-muted">Ingrese el correo registrado. Le enviaremos un enlace para crear una nueva contraseña.</p>
      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <div class="mb-3">
          <label class="form-label" for="email">Correo</label>
          <input id="email" type="email" class="form-control" formControlName="email" maxlength="100"
                 [class.is-invalid]="form.controls.email.invalid && form.controls.email.touched" />
          <app-field-error [control]="form.controls.email" />
        </div>
        <button type="submit" class="btn btn-primary w-100" [disabled]="busy">Enviar enlace</button>
        <a routerLink="/auth/login" class="btn btn-link w-100 mt-2">Volver</a>
      </form>
    }` + AUTH_SHELL_END,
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

@Component({
  selector: 'app-reset-password',
  standalone: false,
  template: AUTH_SHELL_START + `
    <h2 class="h6 mb-3">Crear nueva contraseña</h2>
    @if (!token) {
      <div class="alert alert-warning small">El enlace no es válido. Solicite uno nuevo.</div>
      <a routerLink="/auth/forgot-password" class="btn btn-outline-primary w-100">Solicitar enlace</a>
    } @else {
      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <div class="mb-3">
          <label class="form-label" for="newPassword">Nueva contraseña</label>
          <input id="newPassword" type="password" class="form-control" formControlName="newPassword" maxlength="30" autocomplete="new-password"
                 [class.is-invalid]="form.controls.newPassword.invalid && form.controls.newPassword.touched" />
          <div class="form-text">8 a 30 caracteres, al menos un número y una letra mayúscula.</div>
          <app-field-error [control]="form.controls.newPassword" />
        </div>
        <div class="mb-3">
          <label class="form-label" for="confirm">Confirmar contraseña</label>
          <input id="confirm" type="password" class="form-control" formControlName="confirm" maxlength="30" autocomplete="new-password"
                 [class.is-invalid]="form.controls.confirm.invalid && form.controls.confirm.touched" />
          <app-field-error [control]="form.controls.confirm" />
        </div>
        <button type="submit" class="btn btn-primary w-100" [disabled]="busy">Guardar contraseña</button>
      </form>
    }` + AUTH_SHELL_END,
})
export class ResetPasswordComponent implements OnInit {
  /** Token recibido por query param (?token=...) */
  @Input() token = '';
  private fb = inject(FormBuilder);
  private auth = inject(AuthService);
  private router = inject(Router);
  private toast = inject(ToastService);
  busy = false;
  form = this.fb.nonNullable.group({
    newPassword: ['', [Validators.required, AppValidators.password]],
    confirm: ['', [Validators.required, AppValidators.matches('newPassword')]],
  });

  ngOnInit(): void {
    this.form.controls.newPassword.valueChanges.subscribe(() => this.form.controls.confirm.updateValueAndValidity());
  }

  submit(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.busy = true;
    this.auth.resetPassword(this.token, this.form.getRawValue().newPassword).subscribe({
      next: res => { this.toast.success(res.message); this.router.navigate(['/auth/login']); },
      error: () => { this.busy = false; },
    });
  }
}

const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'login' },
  { path: 'login', component: LoginComponent, title: 'Iniciar sesión' },
  { path: 'forgot-password', component: ForgotPasswordComponent, title: 'Recuperar contraseña' },
  { path: 'reset-password', component: ResetPasswordComponent, title: 'Restablecer contraseña' },
];

@NgModule({
  declarations: [LoginComponent, ForgotPasswordComponent, ResetPasswordComponent],
  imports: [SharedModule, RouterModule.forChild(routes)],
})
export class AuthModule {}
