import { Component, Input, computed, signal } from '@angular/core';
import { CHART_COLORS, ChartItem } from '../charts/chart.models';

/** Dona: distribución de un total (usuarios por estado, turnos por tipo). */
@Component({
  selector: 'app-donut-chart',
  templateUrl: './donut-chart.component.html',
})
export class DonutChartComponent {
  private readonly data = signal<ChartItem[]>([]);
  @Input() set items(v: ChartItem[]) { this.data.set(v ?? []); }
  @Input() size = 150;
  @Input() centerLabel = 'Total';
  @Input() ariaLabel = 'Gráfico de distribución';
  @Input() emptyText = 'Sin datos.';

  readonly total = computed(() => this.data().reduce((s, i) => s + i.value, 0));
  readonly segments = computed(() => {
    const total = this.total();
    const circumference = 2 * Math.PI * 46;
    let acc = 0;
    return this.data().filter(i => i.value > 0).map((i, idx) => {
      const len = (i.value / total) * circumference;
      const seg = {
        label: i.label, value: i.value, color: i.color || CHART_COLORS[idx % CHART_COLORS.length],
        dash: `${len} ${circumference - len}`, offset: -acc, pct: Math.round((i.value / total) * 100),
      };
      acc += len;
      return seg;
    });
  });
}
