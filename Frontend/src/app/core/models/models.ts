import { ContractStatusId, TurnStatusId, UserStatusId } from '../constants/statuses';

export type RoleName = 'ADMINISTRADOR' | 'GESTOR' | 'CAJERO';

export const ROLES = {
  admin: 'ADMINISTRADOR' as RoleName,
  manager: 'GESTOR' as RoleName,
  cashier: 'CAJERO' as RoleName,
};

export const ROLE_IDS = { admin: 1, manager: 2, cashier: 3 };

export type { ApiProblem } from '../http/api-error';

export interface MessageResponse { message: string; }

export interface User {
  userId: number;
  username: string;
  fullName: string;
  email: string;
  rolId: number;
  rolName: RoleName;
  statusId: UserStatusId;
  statusDescription: string;
  creationDate: string;
  userCreate: number | null;
  createdByUsername: string | null;
  userApproval: number | null;
  dateApproval: string | null;
  lastLogin: string | null;
  failedAttempts: number;
}

export interface LoginResponse { token: string; expiresAt: string; user: User; }

export interface MenuItem { menuId: number; title: string; route: string; icon: string; order: number; }

export interface CreateUserRequest { username: string; fullName: string; email: string; password: string; rolId: number; }
export interface UpdateUserRequest { username: string; fullName: string; email: string; rolId: number; password: string | null; }

/** Página de resultados de la API. */
export interface PagedResult<T> { items: T[]; page: number; pageSize: number; totalCount: number; }

export type ImportStatus = 'Queued' | 'Running' | 'Completed' | 'Failed';

/** Carga masiva procesada en segundo plano. */
export interface ImportJob {
  id: string; kind: 'users' | 'clients'; status: ImportStatus; fileName: string; fileBytes: number;
  createdBy: number; createdByUsername: string | null; createdAt: string; startedAt: string | null; finishedAt: string | null;
  totalRows: number; processedRows: number; createdRows: number; failedRows: number; failureReason: string | null;
}

export interface ImportError { row: number; message: string; }

/** Resultado de subir un archivo: duplicate indica que ese mismo archivo ya estaba cargado (se devuelve su trabajo). */
export interface BulkUpload { job: ImportJob; duplicate: boolean; }

export interface Client {
  clientId: number;
  name: string;
  lastName: string;
  identification: string;
  email: string;
  phoneNumber: string;
  address: string;
  referenceAddress: string;
  active: boolean;
  creationDate: string;
}
export type ClientRequest = Omit<Client, 'clientId' | 'active' | 'creationDate'>;

export interface CashUser { userId: number; username: string; fullName: string; assignDate: string; }
export interface Cash {
  cashId: number;
  cashDescription: string;
  active: boolean;
  users: CashUser[];
  sessionUserId: number | null;
  sessionUsername: string | null;
  sessionStart: string | null;
}
export interface CashSession { cashSessionId: number; cashId: number; cashDescription: string; userId: number; startDate: string; openingAmount: number; }

/** Situación de una sesión de caja respecto al arqueo (CashSessionStatuses en la API). */
export type CashSessionStatus = 'open' | 'balanced' | 'difference' | 'uncounted';

export interface MethodTotal { methodPaymentId: number; description: string; count: number; amount: number; }

/**
 * Sesión de caja con su arqueo. `expectedCash` es el valor congelado al cerrar con arqueo; en una sesión abierta o
 * cerrada sin arqueo se calcula con los cobros vigentes.
 */
export interface CashSessionSummary {
  cashSessionId: number; cashId: number; cashDescription: string; userId: number; username: string; fullName: string;
  startDate: string; endDate: string | null; status: CashSessionStatus;
  openingAmount: number; expectedCash: number; declaredCash: number | null; difference: number | null; closeNote: string | null;
  paymentsCount: number; paymentsTotal: number; byMethod: MethodTotal[];
}

export interface CloseCashRequest { declaredCash: number | null; note: string | null; }

/** Tipo de hecho del historial del cliente (ClientHistoryKinds en la API). */
export type ClientHistoryKind = 'client.created' | 'contract.created' | 'contract.cancelled' | 'payment' | 'payment.voided' | 'attention';

/**
 * Hecho del historial del cliente. `title`/`detail` según el tipo: servicio y forma de pago (contrato), forma de pago y
 * referencia (pago), motivo (anulación), tipo y detalle (atención). `relatedId`: contrato sustituido por un cambio de servicio.
 */
export interface ClientHistoryEvent {
  occurredAt: string; kind: ClientHistoryKind; contractId: number | null; paymentId: number | null; relatedId: number | null;
  amount: number | null; title: string | null; detail: string | null; username: string | null;
}

/** Registro de auditoría (GET /api/audit). Fechas en UTC; `details` es JSON serializado por la API. */
export interface AuditLog {
  id: number; occurredAt: string; userId: number | null; username: string | null; action: string; entityType: string;
  entityId: string | null; details: string | null; ipAddress: string | null; correlationId: string | null;
}

/** Filtros de la auditoría: `from` incluido y `to` excluido, como instantes UTC (ISO 8601). */
export interface AuditQuery { from: string | null; to: string | null; action: string | null; entityType: string | null; entityId: string | null; }

/** Reportes exportables y sus formatos (GET /api/reports/{report}?from&to&format). */
export type ExportReport = 'payments' | 'turns';
export type ExportFormat = 'csv' | 'xlsx';

/** Ingresos de un día por caja (cashId null: pagos sin sesión de caja), cajero y forma de pago, sin anulados. */
export interface DailyIncome {
  date: string; paymentsCount: number; total: number;
  byCash: { cashId: number | null; cashDescription: string; count: number; amount: number; cashAmount: number }[];
  byCashier: { userId: number; username: string; fullName: string; count: number; amount: number; cashAmount: number }[];
  byMethod: MethodTotal[];
  voidedCount: number; voidedAmount: number;
}

export interface CashSessionQuery {
  from?: string | null; to?: string | null; cashId?: number | null; userId?: number | null; status?: CashSessionStatus | null;
}

export interface Turn {
  turnId: number;
  description: string;
  date: string;
  turnDate: string;
  cashId: number;
  cashDescription: string;
  userGestorId: number;
  gestorUsername: string;
  attentionTypeId: string;
  attentionTypeDescription: string;
  statusId: TurnStatusId;
  statusDescription: string;
  userCashierId: number | null;
  cashierUsername: string | null;
  calledAt: string | null;
  attendedAt: string | null;
}

export interface Attention {
  attentionId: number;
  turnId: number;
  turnDescription: string;
  clientId: number;
  clientName: string;
  attentionTypeId: string;
  attentionTypeDescription: string;
  attentionStatusId: string;
  userCashierId: number;
  cashierUsername: string;
  attentionDate: string;
  detail: string | null;
}

export interface Device { deviceId: number; deviceName: string; }
export interface InternetService {
  serviceId: number;
  serviceName: string;
  serviceDescription: string;
  speedMbps: number;
  price: number;
  active: boolean;
  devices: Device[];
}
export interface ServiceRequest {
  serviceName: string; serviceDescription: string; speedMbps: number; price: number; active: boolean; devices: string[] | null;
}

export interface CatalogItem { id: string; description: string; }
export interface MethodPayment { methodPaymentId: number; description: string; }
export interface Rol { rolId: number; rolName: RoleName; }

export interface Contract {
  contractId: number;
  startDate: string;
  endDate: string;
  serviceId: number;
  serviceName: string;
  speedMbps: number;
  price: number;
  statusId: ContractStatusId;
  statusDescription: string;
  clientId: number;
  clientName: string;
  clientIdentification: string;
  methodPaymentId: number;
  methodPaymentDescription: string;
  previousContractId: number | null;
  creationDate: string;
}

/** Pago; los campos `voided*` solo vienen informados en pagos anulados (`includeVoided`). */
export interface Payment {
  paymentId: number;
  paymentDate: string;
  clientId: number;
  clientName: string;
  contractId: number;
  amount: number;
  methodPaymentId: number;
  methodPaymentDescription: string;
  userCashierId: number;
  reference: string | null;
  voidedAt?: string | null;
  voidedBy?: number | null;
  voidReason?: string | null;
}

export interface HomeSummary {
  user: User;
  turnsAttendedToday: number;
  turnsScope: string;
  pendingApprovals: User[];
  assignedCashes: Cash[];
}

export interface CountItem { key: string; label: string; count: number; }
export interface ActiveSession { userId: number; username: string; rolName: string; startDate: string; lastActivity: string; }
export interface UserIndicators {
  totalUsers: number;
  activeSessions: number;
  withoutSession: number;
  blocked: number;
  pending: number;
  inactive: number;
  active: number;
  deleted: number;
  loginsToday: number;
  byStatus: CountItem[];
  byRole: CountItem[];
  sessions: ActiveSession[];
}
export interface CashIndicator {
  cashId: number; cashDescription: string; active: boolean; assignedUsers: number; currentOperator: string | null;
  turnsCreated: number; turnsAttended: number; turnsPending: number; turnsCancelled: number;
}
export interface CashierIndicator {
  userId: number; username: string; turnsAttended: number; attentions: number; contractsCreated: number; payments: number; paymentsAmount: number;
}
export interface ManagerIndicator { userId: number; username: string; turnsAssigned: number; turnsAttended: number; usersCreated: number; }
export interface OperationIndicators {
  from: string; to: string;
  cashes: CashIndicator[];
  cashiers: CashierIndicator[];
  managers: ManagerIndicator[];
  turnsByType: CountItem[];
  /** Actividad por día del rango (turnos generados y monto cobrado), agregada en el servidor. */
  daily: DailyActivity[];
}

export interface DailyActivity { date: string; turns: number; paymentsAmount: number; }
