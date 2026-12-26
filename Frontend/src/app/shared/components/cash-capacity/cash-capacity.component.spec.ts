import { TestBed } from '@angular/core/testing';
import { CashCapacityComponent } from './cash-capacity.component';
import { MAX_CASHIERS_PER_CASH } from '../../../core/constants/limits';

describe('CashCapacityComponent', () => {
  const render = (assigned: number) => {
    const fixture = TestBed.createComponent(CashCapacityComponent);
    fixture.componentRef.setInput('assigned', assigned);
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).querySelector('.capacity')!;
  };

  it('pinta un cupo por cajero permitido y marca los ocupados', () => {
    const el = render(1);
    expect(el.querySelectorAll('.slot').length).toBe(MAX_CASHIERS_PER_CASH);
    expect(el.querySelectorAll('.slot.on').length).toBe(1);
    expect(el.textContent).toBe(`1/${MAX_CASHIERS_PER_CASH}`);
    expect(el.getAttribute('aria-label')).toBe(`1 de ${MAX_CASHIERS_PER_CASH} cupos ocupados`);
    expect(el.classList).not.toContain('full');
  });

  it('marca la caja como llena al alcanzar el máximo', () => {
    expect(render(MAX_CASHIERS_PER_CASH).classList).toContain('full');
  });
});
