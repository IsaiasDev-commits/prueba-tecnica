import { Component, Input } from '@angular/core';
import { NgClass } from '@angular/common';

/** Indicador numérico con etiqueta, pista y tono de color. */
@Component({
  selector: 'app-kpi',
  templateUrl: './kpi.component.html',
  imports: [NgClass],
})
export class KpiComponent {
  @Input() label = '';
  @Input() value: string | number | null = '';
  @Input() hint = '';
  @Input() tone: 'blue' | 'teal' | 'amber' | 'red' | 'green' | 'slate' | 'feature' = 'slate';
}
