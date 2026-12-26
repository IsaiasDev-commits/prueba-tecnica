import { Component, Input, signal } from '@angular/core';
import { ChartItem } from '../charts/chart.models';

/** Barras horizontales: comparación entre categorías (cajeros, gestores, tipos de atención). */
@Component({
  selector: 'app-hbar-chart',
  templateUrl: './hbar-chart.component.html',
})
export class HBarChartComponent {
  private _items: ChartItem[] = [];
  readonly max = signal(0);
  @Input() set items(v: ChartItem[]) { this._items = v ?? []; this.max.set(Math.max(0, ...this._items.map(i => i.value))); }
  get items(): ChartItem[] { return this._items; }
  @Input() color = '#2563EB';
  @Input() currency = false;
  @Input() ariaLabel = 'Gráfico de barras';
  @Input() emptyText = 'Sin datos para el periodo seleccionado.';
  pct(v: number): number { return this.max() > 0 ? Math.max(v > 0 ? 2 : 0, (v / this.max()) * 100) : 0; }
  format(v: number): string {
    return this.currency
      ? new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' }).format(v)
      : new Intl.NumberFormat('es-EC').format(v);
  }
}
