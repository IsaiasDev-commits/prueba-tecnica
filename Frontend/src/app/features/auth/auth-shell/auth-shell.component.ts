import { Component } from '@angular/core';
import { LogoComponent } from '../../../shared/components/logo/logo.component';
import { IconComponent } from '../../../shared/components/icon/icon.component';

/**
 * Estructura común de las pantallas de acceso: panel institucional (con la composición gráfica de red y señal)
 * + zona del formulario, que cada pantalla proyecta con <ng-content>.
 */
@Component({
  selector: 'app-auth-shell',
  templateUrl: './auth-shell.component.html',
  imports: [LogoComponent, IconComponent],
})
export class AuthShellComponent {}
