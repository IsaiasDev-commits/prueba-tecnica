import { Component, Input, computed, signal } from '@angular/core';
import { ChartItem } from '../charts/chart.models';

/** Columnas por día: evolución temporal (turnos / recaudación) calculada a partir de registros reales. */
@Component({
  selector: 'app-column-chart',
  templateUrl: './column-chart.component.html',
})
export class ColumnChartComponent {
  readonly Math = Math;
  readonly W = 640;
  readonly H = 220;
  private readonly data = signal<ChartItem[]>([]);
  @Input() set items(v: ChartItem[]) { this.data.set(v ?? []); }
  @Input() color = '#2563EB';
  @Input() currency = false;
  @Input() ariaLabel = 'Gráfico temporal';
  @Input() emptyText = 'Sin registros en el periodo seleccionado.';

  readonly points = computed(() => this.data());
  readonly hasData = computed(() => this.data().some(p => p.value > 0));
  /** Paso "redondo" (1, 2, 5 × 10^n) para un máximo de 4 divisiones; nunca menor a 1 en conteos. */
  private readonly step = computed(() => {
    const m = Math.max(0, ...this.data().map(p => p.value));
    if (m <= 0) return 1;
    const raw = m / 4;
    const pow = Math.pow(10, Math.floor(Math.log10(raw)));
    const nice = [1, 2, 5, 10].map(f => f * pow).find(v => v >= raw) ?? 10 * pow;
    return this.currency ? nice : Math.max(1, Math.ceil(nice));
  });
  readonly max = computed(() => {
    const m = Math.max(0, ...this.data().map(p => p.value));
    return Math.max(this.step(), Math.ceil(m / this.step()) * this.step());
  });
  readonly ticks = computed(() => {
    const ticks: number[] = [];
    for (let v = 0; v <= this.max() + 1e-9; v += this.step()) ticks.push(v);
    return ticks;
  });
  readonly bw = computed(() => Math.max(2, ((this.W - 44) / Math.max(1, this.data().length)) * 0.7));

  x(i: number): number { const step = (this.W - 44) / Math.max(1, this.data().length); return 44 + i * step + (step - this.bw()) / 2; }
  y(v: number): number { return 8 + (this.H - 28) * (1 - v / this.max()); }
  showLabel(i: number): boolean { const n = this.data().length; const every = Math.ceil(n / 10); return i % every === 0 || i === n - 1; }
  short(v: number): string { return v >= 1000 ? `${Math.round(v / 100) / 10}k` : `${Math.round(v * 10) / 10}`; }
  format(v: number): string {
    return this.currency
      ? new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' }).format(v)
      : new Intl.NumberFormat('es-EC').format(v);
  }
}
