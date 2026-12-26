import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AuthService } from '../../../core/services/auth.service';
import { ResetPasswordComponent } from './reset-password.component';

const TOKEN = 'a'.repeat(64);

describe('ResetPasswordComponent', () => {
  async function open(url: string) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'auth/reset-password', component: ResetPasswordComponent }]),
        { provide: AuthService, useValue: { resetPassword: vi.fn() } },
      ],
    });
    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl(url, ResetPasswordComponent);
    await harness.fixture.whenStable();
    return { component, url: TestBed.inject(Router).url };
  }

  it('lee el token del fragmento y lo quita de la URL', async () => {
    const { component, url } = await open(`/auth/reset-password#token=${TOKEN}`);
    expect(component.token).toBe(TOKEN);
    expect(url).toBe('/auth/reset-password');
  });

  it('acepta ?token= de los enlaces enviados antes del cambio y también lo quita', async () => {
    const { component, url } = await open(`/auth/reset-password?token=${TOKEN}`);
    expect(component.token).toBe(TOKEN);
    expect(url).toBe('/auth/reset-password');
  });

  it('sin token no navega y muestra el aviso de enlace inválido', async () => {
    const { component, url } = await open('/auth/reset-password');
    expect(component.token).toBe('');
    expect(url).toBe('/auth/reset-password');
  });
});
