import { Component } from '@angular/core';

@Component({
  selector: 'app-root',
  standalone: false,
  template: `
    <router-outlet></router-outlet>
    <app-toasts></app-toasts>
    <app-confirm-dialog></app-confirm-dialog>
    <app-loading></app-loading>`,
})
export class App {}
