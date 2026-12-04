import { Component, ElementRef, Injectable, Input, ViewChild, computed, signal } from '@angular/core';

/* =====================================================================
   Identidad: logotipo InternetCash (SVG original)
   Línea de tendencia con nodos conectados (gestión financiera / red) que
   culmina en un nodo que emite señal (conectividad).
   ===================================================================== */
@Component({
  selector: 'app-logo',
  standalone: false,
  template: `
    <span class="d-inline-flex align-items-center gap-2">
      <svg [attr.width]="size" [attr.height]="size" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
        <rect width="40" height="40" rx="10" fill="#2563EB" />
        <path d="M27.4 8.3a5.2 5.2 0 0 1 7.2 0" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" opacity=".55" />
        <path d="M25 5.6a8.6 8.6 0 0 1 12 0" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" opacity=".3" />
        <polyline points="8.5,28.5 15.5,20 21.5,24 31,13" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="8.5" cy="28.5" r="2.6" fill="#fff" />
        <circle cx="15.5" cy="20" r="2.6" fill="#fff" />
        <circle cx="21.5" cy="24" r="2.6" fill="#fff" />
        <circle cx="31" cy="13" r="3.6" fill="#2DD4BF" stroke="#fff" stroke-width="1.6" />
      </svg>
      @if (word) {
        <span class="logo-word" [style.font-size.px]="size * 0.5">
          <span class="fw-bold" [style.color]="tone === 'light' ? '#F8FAFC' : '#0F172A'" style="letter-spacing: -0.01em">Internet</span><span class="fw-bold" [style.color]="tone === 'light' ? '#2DD4BF' : '#0D9488'">Cash</span>
          @if (tagline) { <span class="d-block fw-normal" [style.color]="tone === 'light' ? '#94A3B8' : '#64748B'" style="font-size: 0.6875rem; letter-spacing: 0.02em; margin-top: -2px">{{ tagline }}</span> }
        </span>
      }
    </span>`,
})
export class LogoComponent {
  @Input() size = 34;
  @Input() word = true;
  @Input() tone: 'light' | 'dark' = 'dark';
  @Input() tagline = '';
}

/* =====================================================================
   Iconos funcionales (solo para mensajes, estados y acciones de archivo)
   ===================================================================== */
const ICONS: Record<string, string> = {
  check: 'M20 6 9 17l-5-5',
  alert: 'M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  info: 'M12 16v-4m0-4h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z',
  error: 'M12 8v4m0 4h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z',
  search: 'M21 21l-4.3-4.3M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14z',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  chevron: 'M15 18l-6-6 6-6',
  trash: 'M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14',
  inbox: 'M22 12h-6l-2 3h-4l-2-3H2M5.5 5h13l3.5 7v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z',
  menu: 'M4 6h16M4 12h16M4 18h16',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  signal: 'M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01',
  receipt: 'M4 2v20l3-2 3 2 3-2 3 2 3-2 1 .7V2l-3 2-3-2-3 2-3-2-3 2zM8 8h8M8 12h8M8 16h5',
  queue: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
};

@Component({
  selector: 'app-icon',
  standalone: false,
  template: `<svg [attr.width]="size" [attr.height]="size" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    [attr.stroke-width]="stroke" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path [attr.d]="path" /></svg>`,
  styles: [':host { display: inline-flex; line-height: 0; }'],
})
export class IconComponent {
  @Input() name = 'info';
  @Input() size = 16;
  @Input() stroke = 2;
  get path(): string { return ICONS[this.name] ?? ICONS['info']; }
}

/* =====================================================================
   KPI, skeleton y estado vacío
   ===================================================================== */
@Component({
  selector: 'app-kpi',
  standalone: false,
  template: `
    <div class="kpi" [ngClass]="'kpi-' + tone">
      <div class="kpi-label">{{ label }}</div>
      <div class="kpi-value">{{ value }}</div>
      @if (hint) { <div class="kpi-hint">{{ hint }}</div> }
    </div>`,
})
export class KpiComponent {
  @Input() label = '';
  @Input() value: string | number | null = '';
  @Input() hint = '';
  @Input() tone: 'blue' | 'teal' | 'amber' | 'red' | 'green' | 'slate' | 'feature' = 'slate';
}

@Component({
  selector: 'app-skeleton',
  standalone: false,
  template: `
    <div class="skeleton-rows" role="status" aria-label="Cargando información">
      @for (r of rowsArray; track $index) {
        <span class="skeleton skeleton-line" [style.width.%]="widths[$index % widths.length]"></span>
      }
    </div>`,
})
export class SkeletonComponent {
  @Input() rows = 5;
  readonly widths = [92, 78, 86, 64, 88, 72];
  get rowsArray(): number[] { return Array.from({ length: this.rows }, (_, i) => i); }
}

@Component({
  selector: 'app-empty-state',
  standalone: false,
  template: `
    <div class="empty-state">
      <div class="empty-art"><app-icon [name]="icon" [size]="36" [stroke]="1.5" /></div>
      <div class="empty-title">{{ title }}</div>
      @if (message) { <div>{{ message }}</div> }
      <ng-content></ng-content>
    </div>`,
})
export class EmptyStateComponent {
  @Input() title = 'Sin información';
  @Input() message = '';
  @Input() icon = 'inbox';
}

/* =====================================================================
   Confirmación de operaciones sensibles
   ===================================================================== */
export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  tone?: 'danger' | 'warning' | 'primary';
}

interface ConfirmState extends ConfirmOptions { resolve: (ok: boolean) => void; }

/** Diálogo de confirmación propio (reemplaza window.confirm) con foco y teclado accesibles. */
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  readonly state = signal<ConfirmState | null>(null);

  ask(options: ConfirmOptions): Promise<boolean> {
    this.state()?.resolve(false);
    return new Promise(resolve => this.state.set({ tone: 'primary', confirmText: 'Confirmar', cancelText: 'Cancelar', ...options, resolve }));
  }

  close(ok: boolean): void {
    const s = this.state();
    this.state.set(null);
    s?.resolve(ok);
  }
}

@Component({
  selector: 'app-confirm-dialog',
  standalone: false,
  template: `
    @if (confirm.state(); as s) {
      <div class="modal d-block confirm-dialog" tabindex="-1" role="alertdialog" aria-modal="true"
           aria-labelledby="confirm-title" aria-describedby="confirm-msg" (keydown.escape)="confirm.close(false)">
        <div class="modal-dialog modal-dialog-centered" style="max-width: 440px">
          <div class="modal-content">
            <div class="modal-body d-flex gap-3">
              <span class="confirm-icon" [ngClass]="'tone-' + s.tone"><app-icon [name]="s.tone === 'primary' ? 'info' : 'alert'" [size]="20" /></span>
              <div>
                <h2 id="confirm-title" class="h5 fw-semibold mb-1">{{ s.title }}</h2>
                <p id="confirm-msg" class="text-muted-2 mb-0 small">{{ s.message }}</p>
              </div>
            </div>
            <div class="modal-footer border-0 pt-0">
              <button type="button" class="btn btn-outline-secondary" (click)="confirm.close(false)">{{ s.cancelText }}</button>
              <button #ok type="button" class="btn" [ngClass]="s.tone === 'danger' ? 'btn-danger' : s.tone === 'warning' ? 'btn-warning' : 'btn-primary'"
                      (click)="confirm.close(true)">{{ s.confirmText }}</button>
            </div>
          </div>
        </div>
      </div>
      <div class="modal-backdrop show" style="z-index: 1055"></div>
    }`,
  styles: ['.confirm-dialog { z-index: 1060; }'],
})
export class ConfirmDialogComponent {
  constructor(readonly confirm: ConfirmService) {}

  /** Al abrirse, el foco pasa al botón de confirmación (navegación por teclado). */
  @ViewChild('ok') set okButton(ref: ElementRef<HTMLButtonElement> | undefined) {
    if (ref) setTimeout(() => ref.nativeElement.focus());
  }
}

/* =====================================================================
   Gráficos (datos reales recibidos por @Input; sin librerías externas)
   ===================================================================== */
export interface ChartItem { label: string; value: number; color?: string; }

export const CHART_COLORS = ['#2563EB', '#0D9488', '#D97706', '#7C3AED', '#DB2777', '#0891B2', '#65A30D', '#475569'];

/** Barras horizontales: comparación entre categorías (cajeros, gestores, tipos de atención). */
@Component({
  selector: 'app-hbar-chart',
  standalone: false,
  template: `
    @if (items.length && max() > 0) {
      <div class="hbar-list" role="img" [attr.aria-label]="ariaLabel">
        @for (i of items; track i.label) {
          <div class="hbar-row">
            <span class="hbar-label" [title]="i.label">{{ i.label }}</span>
            <div class="hbar-track"><div class="hbar-fill" [style.width.%]="pct(i.value)" [style.--bar-color]="i.color || color"></div></div>
            <span class="hbar-value">{{ format(i.value) }}</span>
          </div>
        }
      </div>
      <table class="visually-hidden"><caption>{{ ariaLabel }}</caption>
        <tbody>@for (i of items; track i.label) { <tr><th scope="row">{{ i.label }}</th><td>{{ format(i.value) }}</td></tr> }</tbody></table>
    } @else { <div class="chart-empty">{{ emptyText }}</div> }`,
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

/** Dona: distribución de un total (usuarios por estado, turnos por tipo). */
@Component({
  selector: 'app-donut-chart',
  standalone: false,
  template: `
    @if (total() > 0) {
      <div class="donut-wrap">
        <svg class="donut" [attr.width]="size" [attr.height]="size" viewBox="0 0 120 120" role="img" [attr.aria-label]="ariaLabel">
          <circle cx="60" cy="60" r="46" fill="none" stroke="#EEF2F6" stroke-width="14" />
          @for (s of segments(); track s.label) {
            <circle cx="60" cy="60" r="46" fill="none" [attr.stroke]="s.color" stroke-width="14"
                    [attr.stroke-dasharray]="s.dash" [attr.stroke-dashoffset]="s.offset" transform="rotate(-90 60 60)">
              <title>{{ s.label }}: {{ s.value }}</title>
            </circle>
          }
          <text x="60" y="60" text-anchor="middle" class="donut-center-value">{{ total() }}</text>
          <text x="60" y="76" text-anchor="middle" class="donut-center-label">{{ centerLabel }}</text>
        </svg>
        <ul class="legend">
          @for (s of segments(); track s.label) {
            <li><span class="dot" [style.background]="s.color"></span>{{ s.label }}<span class="v">{{ s.value }}</span>
              <span class="text-muted-2 small" style="min-width: 3rem; text-align: right">{{ s.pct }}%</span></li>
          }
        </ul>
      </div>
    } @else { <div class="chart-empty">{{ emptyText }}</div> }`,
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

/** Columnas por día: evolución temporal (turnos / recaudación) calculada a partir de registros reales. */
@Component({
  selector: 'app-column-chart',
  standalone: false,
  template: `
    @if (hasData()) {
      <svg class="colchart" [attr.viewBox]="'0 0 ' + W + ' ' + H" role="img" [attr.aria-label]="ariaLabel" style="max-height: 240px">
        <g class="grid">
          @for (t of ticks(); track $index) { <line x1="40" [attr.x2]="W" [attr.y1]="y(t)" [attr.y2]="y(t)" /> }
        </g>
        <g class="axis">
          @for (t of ticks(); track $index) { <text x="34" [attr.y]="y(t) + 3" text-anchor="end">{{ short(t) }}</text> }
          @for (p of points(); track p.label; let i = $index) {
            @if (showLabel(i)) { <text [attr.x]="x(i) + bw() / 2" [attr.y]="H - 4" text-anchor="middle">{{ p.label }}</text> }
          }
        </g>
        @for (p of points(); track p.label; let i = $index) {
          <rect class="bar" [attr.x]="x(i)" [attr.y]="y(p.value)" [attr.width]="bw()" [attr.height]="Math.max(0, y(0) - y(p.value))"
                rx="2" [style.--bar-color]="color"><title>{{ p.label }}: {{ format(p.value) }}</title></rect>
        }
      </svg>
      <table class="visually-hidden"><caption>{{ ariaLabel }}</caption>
        <tbody>@for (p of points(); track p.label) { <tr><th scope="row">{{ p.label }}</th><td>{{ format(p.value) }}</td></tr> }</tbody></table>
    } @else { <div class="chart-empty">{{ emptyText }}</div> }`,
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
