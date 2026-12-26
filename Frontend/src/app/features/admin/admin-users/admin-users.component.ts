import { submission } from '../../../shared/state/submission';
import { Component, DestroyRef, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, debounceTime, distinctUntilChanged, map } from 'rxjs';
import { User } from '../../../core/models/models';
import { DashboardApi, UsersApi } from '../../../core/api';
import { ToastService } from '../../../core/services/toast.service';
import { UserFormComponent } from '../../../shared/components/user-form/user-form.component';
import { applyServerErrors } from '../../../shared/utils/form-errors';
import { ConfirmService } from '../../../shared/services/confirm.service';
import { initials } from '../../../shared/utils/text';
import { UserStatus } from '../../../core/constants/statuses';
import { loadable } from '../../../shared/state/loadable';
import { serverPage } from '../../../shared/state/server-page';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { ReactiveFormsModule, FormsModule } from '@angular/forms';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { PaginatorComponent } from '../../../shared/components/paginator/paginator.component';
import { BulkUploadComponent } from '../../../shared/components/bulk-upload/bulk-upload.component';
import { ModalComponent } from '../../../shared/components/modal/modal.component';
import { TitleCasePipe, DatePipe } from '@angular/common';

@Component({
  selector: 'app-admin-users',
  templateUrl: './admin-users.component.html',
  imports: [
    IconComponent,
    ReactiveFormsModule,
    FormsModule,
    LoadStateComponent,
    StatusBadgeComponent,
    EmptyStateComponent,
    PaginatorComponent,
    BulkUploadComponent,
    ModalComponent,
    UserFormComponent,
    TitleCasePipe,
    DatePipe,
  ],
})
export class AdminUsersComponent implements OnInit {
  protected readonly UserStatus = UserStatus;
  private api = inject(UsersApi);
  private dashboard = inject(DashboardApi);
  private destroyRef = inject(DestroyRef);
  private searchInput = new Subject<string>();
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  /** Guarda de envío: una operación a la vez; los errores los notifica el interceptor. */
  readonly submitting = submission();
  @ViewChild(UserFormComponent) userForm?: UserFormComponent;

  readonly statusTabs = [
    { id: '', label: 'Todos' }, { id: UserStatus.Active, label: 'Activos' }, { id: UserStatus.Pending, label: 'Pendientes' },
    { id: UserStatus.Blocked, label: 'Bloqueados' }, { id: UserStatus.Inactive, label: 'Inactivos' },
  ];
  readonly status = signal('');
  readonly search = signal('');
  readonly rolId = signal<number | null>(null);
  /** Listado paginado y filtrado en el servidor. */
  readonly usersPage = serverPage<User>((page, size) =>
    this.api.list({ statusId: this.status() || null, rolId: this.rolId(), search: this.search().trim() || null }, page, size));
  readonly usersState = this.usersPage.state;
  /** Conteos por estado de todos los usuarios (no solo de la página): indicadores del panel de usuarios. */
  readonly indicators = loadable<{ total: number; byStatus: Record<string, number> }>({ total: 0, byStatus: {} });
  readonly modalOpen = signal(false);
  readonly editing = signal<User | null>(null);
  bulkUpload = (file: File) => this.api.bulk(file);

  readonly counts = computed(() => this.indicators.value().byStatus);
  readonly totalUsers = computed(() => this.indicators.value().total);

  ngOnInit(): void {
    // La búsqueda va al servidor: se espera a que el usuario deje de escribir.
    this.searchInput.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe(term => { this.search.set(term); this.usersPage.reset(); });
    this.load();
  }

  /** Recarga la página actual y los conteos (tras crear, editar o cambiar estados). */
  load(): void {
    this.usersPage.load();
    this.indicators.load(this.dashboard.users().pipe(map(i => ({
      total: i.totalUsers,
      byStatus: Object.fromEntries(i.byStatus.map(s => [s.key, s.count])),
    }))));
  }

  onSearch(term: string): void { this.searchInput.next(term); }
  setRol(rolId: number | null): void { this.rolId.set(rolId); this.usersPage.reset(); }

  ini(name: string): string { return initials(name); }
  setStatus(id: string): void { this.status.set(id); this.usersPage.reset(); }
  openCreate(): void { this.editing.set(null); this.modalOpen.set(true); }
  openEdit(u: User): void { this.editing.set(u); this.modalOpen.set(true); }

  save(v: { username: string; fullName: string; email: string; password: string; rolId: number }): void {
    const user = this.editing();
    const request = user
      ? this.api.update(user.userId, { ...v, password: v.password || null })
      : this.api.create(v);
    this.submitting.run(request, () => {
      this.modalOpen.set(false);
      this.toast.success(user ? 'Usuario actualizado.' : 'Usuario registrado.');
      this.load();
    }, e => { if (this.userForm) applyServerErrors(this.userForm.form, e); });
  }

  changeStatus(u: User, statusId: string): void {
    // Si falla, se recarga para que el selector vuelva al estado real.
    this.submitting.run(this.api.changeStatus(u.userId, statusId),
      () => { this.toast.success(`Estado de ${u.username} actualizado.`); this.load(); },
      () => this.load());
  }

  approve(u: User): void { this.submitting.run(this.api.approve(u.userId), () => { this.toast.success('Usuario aprobado.'); this.load(); }); }

  async reject(u: User): Promise<void> {
    if (!(await this.confirm.ask({ title: 'Rechazar usuario', message: `El usuario ${u.username} será rechazado y eliminado lógicamente.`, confirmText: 'Rechazar', tone: 'danger' }))) return;
    this.submitting.run(this.api.reject(u.userId), () => { this.toast.success('Usuario rechazado.'); this.load(); });
  }

  async remove(u: User): Promise<void> {
    if (!(await this.confirm.ask({ title: 'Eliminar usuario', message: `Se eliminará lógicamente al usuario ${u.username}. Sus sesiones se cerrarán y se liberarán sus cajas.`, confirmText: 'Eliminar', tone: 'danger' }))) return;
    this.submitting.run(this.api.delete(u.userId), () => { this.toast.success('Usuario eliminado.'); this.load(); });
  }
}
