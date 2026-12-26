/**
 * Códigos de estado de los catálogos del backend (InternetCash.Domain: UserStatuses, TurnStatuses, ContractStatuses).
 * Objetos `as const` en lugar de `enum`: los valores son exactamente los códigos que viajan en la API, se pueden
 * usar como tipos (uniones de literales) y no generan código adicional.
 */
export const UserStatus = {
  Active: 'ACT',
  Inactive: 'INA',
  Blocked: 'BLO',
  Pending: 'PEN',
} as const;
export type UserStatusId = (typeof UserStatus)[keyof typeof UserStatus];

export const TurnStatus = {
  Pending: 'PEN',
  InAttention: 'EAT',
  Attended: 'ATE',
  Cancelled: 'ANU',
} as const;
export type TurnStatusId = (typeof TurnStatus)[keyof typeof TurnStatus];

export const ContractStatus = {
  Current: 'VIG',
  Renewal: 'REN',
  Replaced: 'SUS',
  Cancelled: 'CAN',
} as const;
export type ContractStatusId = (typeof ContractStatus)[keyof typeof ContractStatus];

/** Contratos sobre los que se puede operar (pagos, cambios, cancelación). */
export const ACTIVE_CONTRACT_STATUSES: readonly ContractStatusId[] = [ContractStatus.Current, ContractStatus.Renewal];

export function isActiveContract(statusId: string): boolean {
  return (ACTIVE_CONTRACT_STATUSES as readonly string[]).includes(statusId);
}
