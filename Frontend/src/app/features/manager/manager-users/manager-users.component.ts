import { submission } from '../../../shared/state/submission';
import { Component, OnInit, ViewChild, inject, signal } from '@angular/core';
import { User } from '../../../core/models/models';
import { UsersApi } from '../../../core/api';
import { ToastService } from '../../../core/services/toast.service';
import { UserFormComponent } from '../../../shared/components/user-form/user-form.component';
import { applyServerErrors } from '../../../shared/utils/form-errors';
import { UserStatus } from '../../../core/constants/statuses';
import { loadable } from '../../../shared/state/loadable';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { BulkUploadComponent } from '../../../shared/components/bulk-upload/bulk-upload.component';
import { TitleCasePipe, DatePipe } from '@angular/common';

@Component({
  selector: 'app-manager-users',
  templateUrl: './manager-users.component.html',
  imports: [
    UserFormComponent,
    StatusBadgeComponent,
    EmptyStateComponent,
    LoadStateComponent,
    BulkUploadComponent,
    TitleCasePipe,
    DatePipe,
  ],
})
export class ManagerUsersComponent implements OnInit {
  protected readonly UserStatus = UserStatus;
  private api = inject(UsersApi);
  private toast = inject(ToastService);
  @ViewChild(UserFormComponent) userForm?: UserFormComponent;
  readonly pendingState = loadable<User[]>([]);
  readonly pending = this.pendingState.value;
  /** Guarda de envío: un registro a la vez; los errores los notifica el interceptor. */
  readonly submitting = submission();
  bulkUpload = (file: File) => this.api.bulk(file);

  ngOnInit(): void { this.loadPending(); }
  loadPending(): void { this.pendingState.load(this.api.pending()); }
  reset(): void { this.userForm?.reset(); }

  save(v: { username: string; fullName: string; email: string; password: string; rolId: number }): void {
    this.submitting.run(this.api.create(v), u => {
      this.toast.success(`Usuario ${u.username} registrado. Pendiente de aprobación del administrador.`);
      this.reset();
      this.loadPending();
    }, e => { if (this.userForm) applyServerErrors(this.userForm.form, e); });
  }
}
