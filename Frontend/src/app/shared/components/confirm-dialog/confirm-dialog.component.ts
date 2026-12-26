import { Component, ElementRef, ViewChild } from '@angular/core';
import { ConfirmService } from '../../services/confirm.service';
import { NgClass } from '@angular/common';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-confirm-dialog',
  templateUrl: './confirm-dialog.component.html',
  styleUrl: './confirm-dialog.component.scss',
  imports: [NgClass, IconComponent],
})
export class ConfirmDialogComponent {
  constructor(readonly confirm: ConfirmService) {}

  /** Al abrirse, el foco pasa al botón de confirmación (navegación por teclado). */
  @ViewChild('ok') set okButton(ref: ElementRef<HTMLButtonElement> | undefined) {
    if (ref) setTimeout(() => ref.nativeElement.focus());
  }
}
