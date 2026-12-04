import { Injectable, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';

/** Título de la pestaña ("Sección · InternetCash") y sección actual para la barra superior. */
@Injectable({ providedIn: 'root' })
export class AppTitleStrategy extends TitleStrategy {
  private title = inject(Title);
  readonly current = signal('');

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const section = this.buildTitle(snapshot) ?? '';
    this.current.set(section);
    this.title.setTitle(section ? `${section} · InternetCash` : 'InternetCash');
  }
}
