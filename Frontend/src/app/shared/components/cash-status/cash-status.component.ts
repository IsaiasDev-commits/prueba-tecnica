import { Component, Input } from '@angular/core';

/** Situación de una caja: inactiva, en operación (hay una sesión abierta) o disponible. */
@Component({
  selector: 'app-cash-status',
  templateUrl: './cash-status.component.html',
})
export class CashStatusComponent {
  @Input({ required: true }) active = false;
  @Input() sessionUsername: string | null = null;
}
