import { Component } from '@angular/core';

@Component({
  selector: 'app-root',
  standalone: false,
  template: `
    <router-outlet></router-outlet>
    <app-toasts></app-toasts>
    <app-loading></app-loading>`,
})
export class App {}
