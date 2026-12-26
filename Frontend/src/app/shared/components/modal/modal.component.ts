import { Component, ElementRef, EventEmitter, Input, Output, ViewChild } from '@angular/core';
import { uniqueId } from '../../utils/unique-id';

/** Modal Bootstrap controlado por Angular (sin dependencias de jQuery/JS de Bootstrap). */
@Component({
  selector: 'app-modal',
  templateUrl: './modal.component.html',
})
export class ModalComponent {
  @Input() open = false;
  @Input() title = '';
  @Input() size: 'md' | 'lg' | 'xl' = 'md';
  @Output() closed = new EventEmitter<void>();
  readonly titleId = uniqueId('modal-title-');

  /** Al abrirse, el foco pasa al primer campo del diálogo (o al diálogo) para la navegación por teclado. */
  @ViewChild('content') set content(ref: ElementRef<HTMLElement> | undefined) {
    if (!ref) return;
    setTimeout(() => {
      const first = ref.nativeElement.querySelector<HTMLElement>('input:not([type=hidden]):not([disabled]), select, textarea');
      (first ?? ref.nativeElement).focus();
    });
  }

  onBackdrop(event: MouseEvent): void {
    if ((event.target as HTMLElement).classList.contains('modal')) this.closed.emit();
  }
}
