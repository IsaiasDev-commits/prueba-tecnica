import { DestroyRef } from '@angular/core';
import { Subject, throwError } from 'rxjs';
import { Submission } from './submission';

class FakeDestroyRef implements DestroyRef {
  private callbacks: (() => void)[] = [];
  destroyed = false;
  onDestroy(callback: () => void): () => void { this.callbacks.push(callback); return () => undefined; }
  destroy(): void { this.destroyed = true; this.callbacks.forEach(c => c()); }
}

describe('Submission', () => {
  it('ignora un segundo envío mientras el primero está en curso', () => {
    const s = new Submission(new FakeDestroyRef());
    const first = new Subject<number>();
    const results: number[] = [];
    expect(s.run(first, v => results.push(v))).toBe(true);
    expect(s.active()).toBe(true);
    expect(s.run(new Subject<number>(), v => results.push(v))).toBe(false);
    first.next(1); first.complete();
    expect(results).toEqual([1]);
    expect(s.active()).toBe(false);
  });

  it('libera la guarda cuando la operación falla, sin llamar a onSuccess', () => {
    const s = new Submission(new FakeDestroyRef());
    let called = false;
    let failed: unknown;
    s.run(throwError(() => new Error('500')), () => { called = true; }, e => { failed = e; });
    expect(called).toBe(false);
    expect((failed as Error).message).toBe('500');
    expect(s.active()).toBe(false);
  });

  it('cancela la operación pendiente al destruirse el componente', () => {
    const ref = new FakeDestroyRef();
    const s = new Submission(ref);
    const op = new Subject<number>();
    s.run(op, () => undefined);
    ref.destroy();
    expect(op.observed).toBe(false);
  });
});
