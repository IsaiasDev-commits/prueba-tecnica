import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, Validators, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { ToastService } from '../../../core/services/toast.service';
import { AppValidators } from '../../../shared/validators/app-validators';
import { AuthShellComponent } from '../auth-shell/auth-shell.component';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';

@Component({
  selector: 'app-reset-password',
  templateUrl: './reset-password.component.html',
  imports: [
    AuthShellComponent,
    IconComponent,
    RouterLink,
    ReactiveFormsModule,
    FieldErrorComponent,
  ],
})
export class ResetPasswordComponent implements OnInit {
  /**
   * Token del enlace del correo. Viaja en el fragmento (`#token=…`), que el navegador no envía al servidor: así no
   * queda en los logs de acceso de nginx. `?token=` se acepta para los enlaces enviados antes de este cambio.
   */
  token = '';
  private route = inject(ActivatedRoute);
  private fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private auth = inject(AuthService);
  private router = inject(Router);
  private toast = inject(ToastService);
  busy = false;
  form = this.fb.nonNullable.group({
    newPassword: ['', [Validators.required, AppValidators.password]],
    confirm: ['', [Validators.required, AppValidators.matches('newPassword')]],
  });

  ngOnInit(): void {
    const snapshot = this.route.snapshot;
    this.token = new URLSearchParams(snapshot.fragment ?? '').get('token') ?? snapshot.queryParamMap.get('token') ?? '';
    // Fuera de la barra de direcciones y del historial del navegador.
    if (this.token) void this.router.navigate([], { relativeTo: this.route, replaceUrl: true });
    this.form.controls.newPassword.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.form.controls.confirm.updateValueAndValidity());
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
