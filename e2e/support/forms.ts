import { PASS, email } from './env';
import type { App } from './app';

/** Registra un usuario con el formulario (administrador: abre el modal; gestor: el formulario ya está en la página). */
export async function createUser(a: App, username: string, role: string, fromAdmin: boolean) {
  if (fromAdmin) await a.page.getByRole('button', { name: 'Nuevo usuario' }).click();
  await a.page.fill('[formcontrolname=username]', username);
  await a.selectByText('[formcontrolname=rolId]', role);
  await a.page.fill('[formcontrolname=fullName]', `Usuario ${username}`);
  await a.page.fill('[formcontrolname=email]', email(username));
  await a.page.fill('[formcontrolname=password]', PASS);
  return a.api('POST', /\/api\/users$/, () => a.page.getByRole('button', { name: 'Registrar usuario' }).click());
}
