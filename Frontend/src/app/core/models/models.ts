export type RoleName = 'ADMINISTRADOR' | 'GESTOR' | 'CAJERO';

export const ROLES = {
  admin: 'ADMINISTRADOR' as RoleName,
  manager: 'GESTOR' as RoleName,
  cashier: 'CAJERO' as RoleName,
};

export const ROLE_IDS = { admin: 1, manager: 2, cashier: 3 };

export interface ApiError {
  status: number;
  message: string;
  errors?: Record<string, string[]> | null;
}

export interface MessageResponse { message: string; }

export interface User {
  userId: number;
  username: string;
  fullName: string;
  email: string;
  rolId: number;
  rolName: RoleName;
  statusId: string;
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

export interface BulkResult { totalRows: number; created: number; errors: { row: number; message: string }[]; }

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
export interface CashSession { cashSessionId: number; cashId: number; cashDescription: string; userId: number; startDate: string; }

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
  statusId: string;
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
  statusId: string;
  statusDescription: string;
  clientId: number;
  clientName: string;
  clientIdentification: string;
  methodPaymentId: number;
  methodPaymentDescription: string;
  previousContractId: number | null;
  creationDate: string;
}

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
}
