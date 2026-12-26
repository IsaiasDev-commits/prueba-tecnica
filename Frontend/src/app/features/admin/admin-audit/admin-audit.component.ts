import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { AuditApi } from '../../../core/api';
import { AuditLog, AuditQuery } from '../../../core/models/models';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { ModalComponent } from '../../../shared/components/modal/modal.component';
import { PaginatorComponent } from '../../../shared/components/paginator/paginator.component';
import { loadable } from '../../../shared/state/loadable';
import { serverPage } from '../../../shared/state/server-page';
import { isoDate, today } from '../../../shared/utils/dates';

/** Nombre legible de cada acción; una acción nueva sin traducir se muestra con su código. */
export const AUDIT_ACTION_LABELS: Record<string, string> = {
  create: 'Alta de registro', update: 'Modificación', delete: 'Eliminación',
  'cash.assign_cashier': 'Asignación de cajero', 'cash.open': 'Apertura de caja', 'cash.close': 'Cierre de caja (arqueo)',
  'turn.create': 'Creación de turno', 'contract.change_service': 'Cambio de servicio',
  'payment.receipt': 'Emisión de comprobante', 'report.export': 'Exportación de reporte',
  'import.queued': 'Carga masiva encolada', 'import.completed': 'Carga masiva completada', 'import.failed': 'Carga masiva fallida',
  'auth.login': 'Inicio de sesión', 'auth.login_failed': 'Inicio de sesión fallido', 'auth.account_blocked': 'Cuenta bloqueada',
  'auth.logout': 'Cierre de sesión', 'auth.refresh_token_reused': 'Reutilización de token de refresco',
  'auth.password_reset': 'Restablecimiento de contraseña',
};

export const actionLabel = (action: string): string => AUDIT_ACTION_LABELS[action] ?? action;

/**
 * Rango de días locales del formulario como instantes UTC para la API: `from` al inicio del primer día y `to` (excluido)
 * al inicio del día siguiente al último.
 */
export function toUtcRange(from: string | null, to: string | null): Pick<AuditQuery, 'from' | 'to'> {
  const start = (day: string) => new Date(`${day}T00:00:00`);
  const next = (day: string) => { const d = start(day); d.setDate(d.getDate() + 1); return d; };
  return { from: from ? start(from).toISOString() : null, to: to ? next(to).toISOString() : null };
}

/** Detalle JSON con sangría; si no es JSON válido se muestra tal cual. */
export function prettyDetails(details: string | null): string {
  if (!details) return '';
  try { return JSON.stringify(JSON.parse(details), null, 2); } catch { return details; }
}

/** Consulta de la auditoría de acciones administrativas, financieras y de seguridad (solo administrador). */
@Component({
  selector: 'app-admin-audit',
  templateUrl: './admin-audit.component.html',
  imports: [ReactiveFormsModule, LoadStateComponent, EmptyStateComponent, PaginatorComponent, ModalComponent, DatePipe],
})
export class AdminAuditComponent implements OnInit {
  private readonly api = inject(AuditApi);
  private readonly fb = inject(FormBuilder);

  readonly label = actionLabel;
  readonly pretty = prettyDetails;
  readonly filter = this.fb.group({
    from: [isoDate(new Date(Date.now() - 6 * 86_400_000)) as string | null], to: [today() as string | null],
    action: [null as string | null], entityType: [''], entityId: [''],
  });
  readonly actions = loadable<string[]>([]);
  readonly logs = serverPage<AuditLog>((page, size) => this.api.list(this.query(), page, size));
  readonly viewing = signal<AuditLog | null>(null);

  ngOnInit(): void {
    this.actions.load(this.api.actions());
    this.logs.load();
  }

  search(): void { this.logs.reset(); }

  /** Muestra todo lo ocurrido sobre la misma entidad (p. ej. todas las acciones sobre un pago). */
  followEntity(log: AuditLog): void {
    this.filter.patchValue({ from: null, to: null, action: null, entityType: log.entityType, entityId: log.entityId ?? '' });
    this.viewing.set(null);
    this.search();
  }

  private query(): AuditQuery {
    const f = this.filter.getRawValue();
    return {
      ...toUtcRange(f.from || null, f.to || null), action: f.action,
      entityType: f.entityType?.trim() || null, entityId: f.entityId?.trim() || null,
    };
  }
}
