import { Component, EventEmitter, Input, Output } from '@angular/core';
import { Loadable } from '../../state/loadable';
import { IconComponent } from '../icon/icon.component';
import { SkeletonComponent } from '../skeleton/skeleton.component';

/**
 * Esqueleto mientras se carga por primera vez y, si la carga falla, un aviso con opción de reintentar.
 * Uso: `@if (data.loaded()) { …contenido… } @else { <app-load-state [state]="data" (retry)="load()" /> }`.
 */
@Component({
  selector: 'app-load-state',
  templateUrl: './load-state.component.html',
  imports: [IconComponent, SkeletonComponent],
})
export class LoadStateComponent {
  @Input({ required: true }) state!: Loadable<unknown>;
  @Input() rows = 5;
  @Output() readonly retry = new EventEmitter<void>();
}
