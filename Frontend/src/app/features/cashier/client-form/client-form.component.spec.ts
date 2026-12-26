import { TestBed } from '@angular/core/testing';
import { Client } from '../../../core/models/models';
import { ClientFormComponent } from './client-form.component';

const client: Client = {
  clientId: 7, name: 'Ana', lastName: 'Pérez', identification: '0912345678', email: 'ana@correo.ec', phoneNumber: '0991234567',
  address: 'Av. Principal 123 y Secundaria', referenceAddress: 'Frente al parque central', active: true,
} as Client;

describe('ClientFormComponent', () => {
  const create = () => {
    const fixture = TestBed.createComponent(ClientFormComponent);
    fixture.detectChanges();
    return fixture;
  };

  it('precarga la identificación buscada al registrar y los datos del cliente al editar', () => {
    const fixture = create();
    fixture.componentRef.setInput('identification', '0912345678');
    fixture.detectChanges();
    expect(fixture.componentInstance.form.controls.identification.value).toBe('0912345678');

    fixture.componentRef.setInput('client', client);
    fixture.detectChanges();
    expect(fixture.componentInstance.form.controls.email.value).toBe('ana@correo.ec');
  });

  it('no borra lo escrito cuando solo cambia "busy" (envío en curso o error del servidor)', () => {
    const fixture = create();
    const form = fixture.componentInstance.form;
    form.patchValue({ name: 'Ana', email: 'ana@correo.ec' });

    fixture.componentRef.setInput('busy', true);
    fixture.detectChanges();
    fixture.componentRef.setInput('busy', false);
    fixture.detectChanges();

    expect(form.controls.name.value).toBe('Ana');
    expect(form.controls.email.value).toBe('ana@correo.ec');
  });

  it('emite los datos recortados solo si el formulario es válido', () => {
    const fixture = create();
    const emitted: unknown[] = [];
    fixture.componentInstance.saved.subscribe(v => emitted.push(v));
    fixture.componentInstance.submit();
    expect(emitted).toHaveLength(0);

    fixture.componentInstance.form.setValue({
      name: ' Ana ', lastName: 'Pérez', identification: '0912345678', email: 'ana@correo.ec', phoneNumber: '0991234567',
      address: 'Av. Principal 123 y Secundaria', referenceAddress: 'Frente al parque central',
    });
    fixture.componentInstance.submit();
    expect(emitted).toEqual([expect.objectContaining({ name: 'Ana', identification: '0912345678' })]);
  });
});
