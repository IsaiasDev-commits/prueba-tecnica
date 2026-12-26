import { Injectable, signal } from '@angular/core';

export type ToastType = 'success' | 'danger' | 'warning' | 'info';
export interface Toast { id: number; type: ToastType; title: string; message: string; details?: string[]; }

@Injectable({ providedIn: 'root' })
export class ToastService {
  private seq = 0;
  readonly toasts = signal<Toast[]>([]);

  success(message: string, title = 'Operación exitosa'): void { this.show('success', title, message); }
  error(message: string, details: string[] = [], title = 'Error'): void { this.show('danger', title, message, details, 8000); }
  warning(message: string, title = 'Atención'): void { this.show('warning', title, message); }
  info(message: string, title = 'Información'): void { this.show('info', title, message); }

  dismiss(id: number): void { this.toasts.update(list => list.filter(t => t.id !== id)); }

  private show(type: ToastType, title: string, message: string, details: string[] = [], timeout = 5000): void {
    const id = ++this.seq;
    // Se muestran como máximo las 4 notificaciones más recientes para no cubrir la interfaz.
    this.toasts.update(list => [...list, { id, type, title, message, details }].slice(-4));
    setTimeout(() => this.dismiss(id), timeout);
  }
}
