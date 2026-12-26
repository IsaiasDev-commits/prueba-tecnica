import { TestBed } from '@angular/core/testing';
import { CashStatusComponent } from './cash-status.component';

describe('CashStatusComponent', () => {
  const render = (active: boolean, sessionUsername: string | null) => {
    const fixture = TestBed.createComponent(CashStatusComponent);
    fixture.componentRef.setInput('active', active);
    fixture.componentRef.setInput('sessionUsername', sessionUsername);
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).querySelector('.status')!;
  };

  it('distingue caja inactiva, en operación y disponible', () => {
    expect(render(false, 'cajero01').textContent).toBe('Inactiva');
    expect(render(true, 'cajero01').classList).toContain('status-teal');
    expect(render(true, null).textContent).toBe('Disponible');
  });
});
