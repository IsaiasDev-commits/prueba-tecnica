import { Injectable, signal } from '@angular/core';

/** Opciones del diálogo de confirmación de operaciones sensibles. */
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
