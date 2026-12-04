import { Component, Input, OnInit, inject } from '@angular/core';
import { NgModule } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule, Routes } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { AuthService, ToastService } from '../../core/services/core.services';
import { SharedModule } from '../../shared/shared.module';
import { AppValidators } from '../../shared/validators/app-validators';

/** Composición gráfica original: red de nodos enlazados y ondas de señal (conectividad). */
const NETWORK_ART = `
  <svg class="auth-art" viewBox="0 0 600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
    <g fill="none" stroke="#2DD4BF" stroke-opacity="0.10" stroke-width="1.5">
      <circle cx="560" cy="860" r="120" /><circle cx="560" cy="860" r="210" /><circle cx="560" cy="860" r="300" /><circle cx="560" cy="860" r="390" />
    </g>
    <g stroke="#94A3B8" stroke-opacity="0.16" stroke-width="1.2">
      <line x1="430" y1="110" x2="525" y2="205" /><line x1="525" y1="205" x2="465" y2="320" /><line x1="465" y1="320" x2="560" y2="410" />
      <line x1="465" y1="320" x2="360" y2="420" /><line x1="360" y1="420" x2="470" y2="540" /><line x1="560" y1="410" x2="470" y2="540" />
      <line x1="470" y1="540" x2="300" y2="610" /><line x1="300" y1="610" x2="190" y2="520" /><line x1="360" y1="420" x2="190" y2="520" />
      <line x1="430" y1="110" x2="320" y2="190" /><line x1="320" y1="190" x2="465" y2="320" /><line x1="300" y1="610" x2="400" y2="720" />
      <line x1="470" y1="540" x2="400" y2="720" />
    </g>
    <g fill="#CBD5E1" fill-opacity="0.28">
      <circle cx="430" cy="110" r="4" /><circle cx="525" cy="205" r="5" /><circle cx="320" cy="190" r="3.5" /><circle cx="560" cy="410" r="4" />
      <circle cx="360" cy="420" r="4.5" /><circle cx="190" cy="520" r="3.5" /><circle cx="300" cy="610" r="4" /><circle cx="400" cy="720" r="4" />
    </g>
    <g fill="#2DD4BF">
      <circle cx="465" cy="320" r="6" fill-opacity="0.9" /><circle cx="465" cy="320" r="14" fill-opacity="0.12" />
      <circle cx="470" cy="540" r="5" fill-opacity="0.75" /><circle cx="470" cy="540" r="12" fill-opacity="0.10" />
    </g>
  </svg>`;

/** Estructura común de las pantallas de acceso: panel institucional + formulario. */
const AUTH_SHELL_START = `
  <div class="auth-layout">
    <aside class="auth-aside">
      ` + NETWORK_ART + `
      <app-logo [size]="38" tone="light" tagline="Gestión de caja" />
      <div>
        <h2>Caja y atención al cliente para su red de internet</h2>
        <p>Plataforma interna para la gestión de turnos, contratos de servicio, pagos y atención en ventanilla.</p>
        <ul class="auth-points">
          <li><span class="pt"><app-icon name="check" [size]="13" [stroke]="3" /></span>Turnos por caja y tipo de atención, con cola en tiempo real</li>
          <li><span class="pt"><app-icon name="check" [size]="13" [stroke]="3" /></span>Contratación, cambios de plan, formas de pago y cancelaciones</li>
          <li><span class="pt"><app-icon name="check" [size]="13" [stroke]="3" /></span>Operación exclusiva por caja y registro de cada atención</li>
        </ul>
      </div>
      <div class="auth-footer">Uso exclusivo del personal autorizado. Las operaciones quedan registradas.</div>
    </aside>
    <main class="auth-main">
      <div class="auth-form fade-in">
        <div class="mobile-brand"><app-logo [size]="36" tagline="Gestión de caja" /></div>`;
const AUTH_SHELL_END = `
        <div class="auth-help">¿Problemas para ingresar? Contacte al administrador del sistema de su agencia.</div>
      </div>
    </main>
  </div>`;

@Component({
  selector: 'app-login',
  standalone: false,
  template: AUTH_SHELL_START + `
    <h1>Iniciar sesión</h1>
    <p class="lead-sm">Ingrese con su usuario o correo institucional.</p>
    @if (error) {
      <div class="auth-alert is-error" role="alert"><app-icon name="error" [size]="16" /><span>{{ error }}</span></div>
    }
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <div class="mb-3">
        <label class="form-label" for="username">Usuario o correo</label>
        <input id="username" class="form-control" formControlName="username" maxlength="120" autocomplete="username"
               [class.is-invalid]="invalid('username')" [attr.aria-invalid]="invalid('username')" />
        <app-field-error [control]="form.controls.username" />
      </div>
      <div class="mb-2">
        <div class="d-flex justify-content-between align-items-baseline">
          <label class="form-label" for="password">Contraseña</label>
          <button class="btn btn-link btn-sm p-0 text-decoration-none" type="button" (click)="showPassword = !showPassword"
                  [attr.aria-pressed]="showPassword" aria-controls="password">{{ showPassword ? 'Ocultar' : 'Mostrar' }}</button>
        </div>
        <input id="password" class="form-control" [type]="showPassword ? 'text' : 'password'" formControlName="password"
               maxlength="30" autocomplete="current-password" [class.is-invalid]="invalid('password')" [attr.aria-invalid]="invalid('password')" />
        <app-field-error [control]="form.controls.password" />
      </div>
      <div class="text-end mb-4">
        <a routerLink="/auth/forgot-password" class="small">¿Olvidó su contraseña?</a>
      </div>
      <button type="submit" class="btn btn-primary btn-lg w-100" [disabled]="busy" [attr.aria-busy]="busy">
        @if (busy) { <span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>Ingresando… } @else { Ingresar }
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
    <h1>Recuperar contraseña</h1>
    @if (sent) {
      <p class="lead-sm">Revise su bandeja de entrada.</p>
      <div class="auth-alert is-success" role="status"><app-icon name="check" [size]="16" /><span>{{ sent }}</span></div>
      <a routerLink="/auth/login" class="btn btn-outline-secondary btn-lg w-100">Volver al inicio de sesión</a>
    } @else {
      <p class="lead-sm">Ingrese el correo registrado. Recibirá un enlace para crear una nueva contraseña.</p>
      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <div class="mb-4">
          <label class="form-label" for="email">Correo electrónico</label>
          <input id="email" type="email" class="form-control" formControlName="email" maxlength="100" autocomplete="email"
                 [class.is-invalid]="form.controls.email.invalid && form.controls.email.touched" />
          <app-field-error [control]="form.controls.email" />
        </div>
        <button type="submit" class="btn btn-primary btn-lg w-100" [disabled]="busy" [attr.aria-busy]="busy">
          @if (busy) { <span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>Enviando… } @else { Enviar enlace }
        </button>
        <a routerLink="/auth/login" class="btn btn-link w-100 mt-2">Volver al inicio de sesión</a>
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
    <h1>Nueva contraseña</h1>
    @if (!token) {
      <p class="lead-sm">No fue posible validar el enlace.</p>
      <div class="auth-alert is-warning" role="alert"><app-icon name="alert" [size]="16" /><span>El enlace no es válido. Solicite uno nuevo.</span></div>
      <a routerLink="/auth/forgot-password" class="btn btn-outline-secondary btn-lg w-100">Solicitar enlace</a>
    } @else {
      <p class="lead-sm">Defina la nueva contraseña de su cuenta.</p>
      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <div class="mb-3">
          <label class="form-label" for="newPassword">Nueva contraseña</label>
          <input id="newPassword" type="password" class="form-control" formControlName="newPassword" maxlength="30" autocomplete="new-password"
                 [class.is-invalid]="form.controls.newPassword.invalid && form.controls.newPassword.touched" aria-describedby="pwd-help" />
          <div class="form-text" id="pwd-help">8 a 30 caracteres, al menos un número y una letra mayúscula.</div>
          <app-field-error [control]="form.controls.newPassword" />
        </div>
        <div class="mb-4">
          <label class="form-label" for="confirm">Confirmar contraseña</label>
          <input id="confirm" type="password" class="form-control" formControlName="confirm" maxlength="30" autocomplete="new-password"
                 [class.is-invalid]="form.controls.confirm.invalid && form.controls.confirm.touched" />
          <app-field-error [control]="form.controls.confirm" />
        </div>
        <button type="submit" class="btn btn-primary btn-lg w-100" [disabled]="busy" [attr.aria-busy]="busy">
          @if (busy) { <span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>Guardando… } @else { Guardar contraseña }
        </button>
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
