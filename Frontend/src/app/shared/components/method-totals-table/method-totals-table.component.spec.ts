import { TestBed } from '@angular/core/testing';
import { MethodTotalsTableComponent } from './method-totals-table.component';

describe('MethodTotalsTableComponent', () => {
  const render = (inputs: Record<string, unknown>) => {
    const fixture = TestBed.createComponent(MethodTotalsTableComponent);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('muestra una fila por forma de pago y el total con su etiqueta', () => {
    const el = render({
      rows: [
        { methodPaymentId: 1, description: 'Efectivo', count: 2, amount: 30 },
        { methodPaymentId: 2, description: 'Tarjeta', count: 1, amount: 12.5 },
      ],
      count: 3, total: 42.5, totalLabel: 'Total cobrado',
    });
    expect(el.querySelectorAll('tbody tr').length).toBe(2);
    expect(el.querySelector('tfoot th')!.textContent).toBe('Total cobrado');
    expect(el.querySelector('tfoot td')!.textContent).toBe('3');
  });

  it('indica que no hay cobros cuando la sesión no tiene ninguno', () => {
    const el = render({ rows: [], count: 0, total: 0 });
    expect(el.querySelector('.empty-row')!.textContent).toContain('Sin cobros en esta sesión.');
    expect(el.querySelector('tfoot th')!.textContent).toBe('Total');
  });
});
