import { Component, Input } from '@angular/core';

/**
 * Logotipo InternetCash (SVG original): línea de tendencia con nodos conectados (gestión financiera y red) que
 * culmina en un nodo que emite señal (conectividad).
 */
@Component({
  selector: 'app-logo',
  templateUrl: './logo.component.html',
})
export class LogoComponent {
  @Input() size = 34;
  @Input() word = true;
  @Input() tone: 'light' | 'dark' = 'dark';
  @Input() tagline = '';
}
