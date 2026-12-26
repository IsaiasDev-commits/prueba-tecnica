import { StatusBadgeComponent } from './status-badge.component';

function tone(status: string, active: boolean | null = null): string {
  const badge = new StatusBadgeComponent();
  badge.status = status;
  badge.active = active;
  return badge.css;
}

describe('StatusBadgeComponent', () => {
  it('asigna el mismo color que la versión anterior a cada código', () => {
    expect(tone('ACT')).toBe('status-success');
    expect(tone('VIG')).toBe('status-success');
    expect(tone('ATE')).toBe('status-success');
    expect(tone('EAT')).toBe('status-teal');
    expect(tone('REN')).toBe('status-info');
    expect(tone('PEN')).toBe('status-warning');
    expect(tone('BLO')).toBe('status-danger');
    expect(tone('CAN')).toBe('status-danger');
    expect(tone('ANU')).toBe('status-danger');
    expect(tone('INA')).toBe('status-neutral');
    expect(tone('SUS')).toBe('status-neutral');
    expect(tone('XYZ')).toBe('status-neutral');
  });

  it('con [active] pinta verde si es true y neutro si es false (como ACT/INA)', () => {
    expect(tone('', true)).toBe('status-success');
    expect(tone('', false)).toBe('status-neutral');
  });
});
