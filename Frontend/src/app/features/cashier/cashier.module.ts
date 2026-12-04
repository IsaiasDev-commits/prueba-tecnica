import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { SharedModule } from '../../shared/shared.module';
import { CashProcessComponent } from './cash-process.component';
import { ClientFormComponent } from './client-form.component';
import { ClientsComponent } from './clients.component';

const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'cash' },
  { path: 'cash', component: CashProcessComponent, title: 'Procesos de caja' },
  { path: 'clients', component: ClientsComponent, title: 'Clientes' },
];

/** Funcionalidades exclusivas del rol Cajero. */
@NgModule({
  declarations: [CashProcessComponent, ClientsComponent, ClientFormComponent],
  imports: [SharedModule, RouterModule.forChild(routes)],
})
export class CashierModule {}
