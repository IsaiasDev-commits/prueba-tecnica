import { Component, inject } from '@angular/core';
import { ToastService } from '../../core/services/toast.service';
import { NgClass } from '@angular/common';
import { IconComponent } from '../../shared/components/icon/icon.component';

@Component({
  selector: 'app-toasts',
  templateUrl: './toasts.component.html',
  imports: [NgClass, IconComponent],
})
export class ToastsComponent {
  readonly toast = inject(ToastService);
  icon(type: string): string {
    return type === 'success' ? 'check' : type === 'danger' ? 'error' : type === 'warning' ? 'alert' : 'info';
  }
}
