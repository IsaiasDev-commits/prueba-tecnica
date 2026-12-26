import { TestBed } from '@angular/core/testing';
import { ROLE_IDS, User } from '../../../core/models/models';
import { UserFormComponent } from './user-form.component';

const user = { userId: 3, username: 'cajero01', fullName: 'Caja Uno', email: 'caja1@correo.ec', rolId: ROLE_IDS.cashier } as User;

describe('UserFormComponent', () => {
  const create = () => {
    const fixture = TestBed.createComponent(UserFormComponent);
    fixture.detectChanges();
    return fixture;
  };

  it('no borra lo escrito cuando solo cambia "busy" (p. ej. usuario duplicado devuelto por el servidor)', () => {
    const fixture = create();
    fixture.componentInstance.form.patchValue({ username: 'cajero02', email: 'caja2@correo.ec' });

    fixture.componentRef.setInput('busy', true);
    fixture.detectChanges();
    fixture.componentRef.setInput('busy', false);
    fixture.detectChanges();

    expect(fixture.componentInstance.form.controls.username.value).toBe('cajero02');
  });

  it('al editar carga el usuario y la contraseña pasa a ser opcional; reset() vuelve a ese estado', () => {
    const fixture = create();
    expect(fixture.componentInstance.form.controls.password.hasError('required')).toBe(true);

    fixture.componentRef.setInput('user', user);
    fixture.detectChanges();
    const form = () => fixture.componentInstance.form;
    expect(form().controls.username.value).toBe('cajero01');
    expect(form().controls.password.valid).toBe(true);

    form().patchValue({ fullName: 'Otro nombre' });
    fixture.componentInstance.reset();
    expect(form().controls.fullName.value).toBe('Caja Uno');
  });
});
