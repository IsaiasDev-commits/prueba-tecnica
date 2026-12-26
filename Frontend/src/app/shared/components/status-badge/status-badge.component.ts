import { Component, Input } from '@angular/core';
import { ContractStatus, TurnStatus, UserStatus } from '../../../core/constants/statuses';
import { NgClass } from '@angular/common';

type Tone = 'status-success' | 'status-teal' | 'status-info' | 'status-warning' | 'status-danger' | 'status-neutral';

/** Color semántico de cada código de estado (usuario, turno y contrato). Los no listados son neutros. */
const TONES: Readonly<Record<string, Tone>> = {
  [UserStatus.Active]: 'status-success',
  [ContractStatus.Current]: 'status-success',
  [TurnStatus.Attended]: 'status-success',
  [TurnStatus.InAttention]: 'status-teal',
  [ContractStatus.Renewal]: 'status-info',
  [UserStatus.Pending]: 'status-warning', // también TurnStatus.Pending (mismo código)
  [UserStatus.Blocked]: 'status-danger',
  [ContractStatus.Cancelled]: 'status-danger',
  [TurnStatus.Cancelled]: 'status-danger',
};

/** Indicador de estado con color semántico según el código, o según un indicador booleano (activo/inactivo). */
@Component({
  selector: 'app-status-badge',
  templateUrl: './status-badge.component.html',
  imports: [NgClass],
})
export class StatusBadgeComponent {
  @Input() status = '';
  @Input() label = '';
  /** Alternativa a `status` para registros con un simple activo/inactivo: verde si es true, neutro si es false. */
  @Input() active: boolean | null = null;

  get css(): Tone {
    if (this.active !== null) return this.active ? 'status-success' : 'status-neutral';
    return TONES[this.status] ?? 'status-neutral';
  }
}
