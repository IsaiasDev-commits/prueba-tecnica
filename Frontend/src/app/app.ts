import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { LoadingComponent } from './layout/loading/loading.component';
import { ToastsComponent } from './layout/toasts/toasts.component';
import { ConfirmDialogComponent } from './shared/components/confirm-dialog/confirm-dialog.component';

@Component({
  selector: 'app-root',
  templateUrl: './app.html',
  imports: [RouterOutlet, ToastsComponent, ConfirmDialogComponent, LoadingComponent],
})
export class App {}
