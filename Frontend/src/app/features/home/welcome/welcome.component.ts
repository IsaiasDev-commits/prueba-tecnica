import { Component, OnInit, computed, inject } from '@angular/core';
import { submission } from '../../../shared/state/submission';
import { HomeSummary, ROLES } from '../../../core/models/models';
import { HomeApi, UsersApi } from '../../../core/api';
import { AuthService } from '../../../core/services/auth.service';
import { ToastService } from '../../../core/services/toast.service';
import { ConfirmService } from '../../../shared/services/confirm.service';
import { initials } from '../../../shared/utils/text';
import { today as businessToday } from '../../../shared/utils/dates';
import { loadable } from '../../../shared/state/loadable';
import { RouterLink } from '@angular/router';
import { KpiComponent } from '../../../shared/components/kpi/kpi.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { TitleCasePipe, DatePipe } from '@angular/common';

@Component({
  selector: 'app-welcome',
  templateUrl: './welcome.component.html',
  imports: [
    RouterLink,
    KpiComponent,
    StatusBadgeComponent,
    EmptyStateComponent,
    LoadStateComponent,
    TitleCasePipe,
    DatePipe,
  ],
})
export class WelcomeComponent implements OnInit {
  private api = inject(HomeApi);
  private users = inject(UsersApi);
  readonly auth = inject(AuthService);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  /** Guarda de envío: una operación a la vez; los errores los notifica el interceptor. */
  readonly submitting = submission();

  readonly summaryState = loadable<HomeSummary | null>(null);
  readonly summary = this.summaryState.value;
  /** Día de negocio (AAAA-MM-DD); el pipe date lo muestra como fecha de calendario, sin convertir de zona. */
  readonly today = businessToday();

  isAdmin = () => this.auth.role() === ROLES.admin;
  isManager = () => this.auth.role() === ROLES.manager;
  isCashier = () => this.auth.role() === ROLES.cashier;

  readonly initials = computed(() => initials(this.auth.user()?.fullName ?? ''));

  readonly roleDescription = computed(() => {
    switch (this.auth.role()) {
      case ROLES.admin: return 'Supervise la operación, apruebe usuarios y administre cajas, servicios y catálogos.';
      case ROLES.manager: return 'Asigne cajeros a las cajas, genere turnos y registre nuevos usuarios.';
      default: return 'Atienda los turnos de su caja: contratos, pagos, cambios de servicio y cancelaciones.';
    }
  });

  readonly availableHint = computed(() => {
    const cashes = this.summary()?.assignedCashes ?? [];
    const free = cashes.filter(c => c.active && !c.sessionUsername).length;
    return `${free} disponible(s) para operar`;
  });

  ngOnInit(): void { this.load(); }

  load(): void {
    this.summaryState.load(this.api.summary(), s => { if (s) this.auth.refreshUser(s.user); });
  }

  approve(id: number): void {
    this.submitting.run(this.users.approve(id), () => { this.toast.success('Usuario aprobado.'); this.load(); });
  }

  async reject(id: number, username: string): Promise<void> {
    const ok = await this.confirm.ask({
      title: 'Rechazar usuario', message: `El usuario ${username} será rechazado y eliminado lógicamente.`,
      confirmText: 'Rechazar', tone: 'danger',
    });
    if (!ok) return;
    this.submitting.run(this.users.reject(id), () => { this.toast.success('Usuario rechazado.'); this.load(); });
  }
}
