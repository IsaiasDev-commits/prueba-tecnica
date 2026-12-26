import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { submission } from '../../../shared/state/submission';
import { Cash, ROLE_IDS, User } from '../../../core/models/models';
import { CashesApi, UsersApi } from '../../../core/api';
import { ToastService } from '../../../core/services/toast.service';
import { ConfirmService } from '../../../shared/services/confirm.service';
import { initials } from '../../../shared/utils/text';
import { UserStatus } from '../../../core/constants/statuses';
import { allPages } from '../../../shared/state/server-page';
import { loadable } from '../../../shared/state/loadable';
import { KpiComponent } from '../../../shared/components/kpi/kpi.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { ReactiveFormsModule } from '@angular/forms';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { CashStatusComponent } from '../../../shared/components/cash-status/cash-status.component';
import { CashCapacityComponent } from '../../../shared/components/cash-capacity/cash-capacity.component';
import { MAX_CASHIERS_PER_CASH } from '../../../core/constants/limits';

@Component({
  selector: 'app-manager-cashes',
  templateUrl: './manager-cashes.component.html',
  imports: [
    KpiComponent,
    LoadStateComponent,
    ReactiveFormsModule,
    EmptyStateComponent,
    CashStatusComponent,
    CashCapacityComponent,
  ],
})
export class ManagerCashesComponent implements OnInit {
  private cashesApi = inject(CashesApi);
  private usersApi = inject(UsersApi);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  /** Guarda de envío: una operación a la vez; los errores los notifica el interceptor. */
  readonly submitting = submission();
  readonly maxCashiers = MAX_CASHIERS_PER_CASH;
  readonly cashesState = loadable<Cash[]>([]);
  readonly cashes = this.cashesState.value;
  readonly cashiers = signal<User[]>([]);

  readonly summary = computed(() => {
    const active = this.cashes().filter(c => c.active);
    return {
      active: active.length,
      withSlots: active.filter(c => c.users.length < MAX_CASHIERS_PER_CASH).length,
      empty: active.filter(c => c.users.length === 0).length,
      operating: active.filter(c => c.sessionUsername).length,
    };
  });

  ngOnInit(): void {
    this.load();
    allPages((p, n) => this.usersApi.list({ rolId: ROLE_IDS.cashier, statusId: UserStatus.Active }, p, n))
      .subscribe({ next: u => this.cashiers.set(u), error: () => this.toast.error('No se pudo cargar la lista de cajeros.') });
  }

  load(): void { this.cashesState.load(this.cashesApi.list()); }
  ini(name: string): string { return initials(name); }

  available(c: Cash): User[] {
    const assigned = new Set(c.users.map(u => u.userId));
    return this.cashiers().filter(u => !assigned.has(u.userId));
  }

  assign(c: Cash, userId: number): void {
    if (!userId) return;
    this.submitting.run(this.cashesApi.assign(c.cashId, userId),
      () => { this.toast.success('Cajero asignado.'); this.load(); },
      () => this.load());
  }

  async unassign(c: Cash, userId: number, name: string): Promise<void> {
    if (!(await this.confirm.ask({ title: 'Quitar cajero', message: `${name} dejará de estar asignado a ${c.cashDescription}.`, confirmText: 'Quitar', tone: 'warning' }))) return;
    this.submitting.run(this.cashesApi.unassign(c.cashId, userId), () => { this.toast.success('Cajero desasignado.'); this.load(); });
  }
}
