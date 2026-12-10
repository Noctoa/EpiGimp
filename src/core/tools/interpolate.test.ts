import { describe, expect, it } from 'vitest';
import { StrokeInterpolator } from './interpolate';

describe('StrokeInterpolator', () => {
  it('emits the first point, then dabs at regular spacing', () => {
    const it = new StrokeInterpolator(() => 1);
    expect(it.add({ x: 0, y: 0, pressure: 1 })).toEqual([{ x: 0, y: 0, pressure: 1 }]);
    const xs = it.add({ x: 10, y: 0, pressure: 1 }).map((p) => p.x);
    expect(xs).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('carries leftover distance across segments', () => {
    const it = new StrokeInterpolator(() => 4);
    it.add({ x: 0, y: 0, pressure: 1 });
    expect(it.add({ x: 3, y: 0, pressure: 1 })).toEqual([]);
    expect(it.add({ x: 9, y: 0, pressure: 1 }).map((p) => p.x)).toEqual([4, 8]);
  });

  it('interpolates pressure', () => {
    const it = new StrokeInterpolator(() => 5);
    it.add({ x: 0, y: 0, pressure: 0 });
    const [mid] = it.add({ x: 10, y: 0, pressure: 1 });
    expect(mid!.pressure).toBeCloseTo(0.5);
  });

  it('ignores zero-length moves', () => {
    const it = new StrokeInterpolator(() => 1);
    it.add({ x: 3, y: 3, pressure: 1 });
    expect(it.add({ x: 3, y: 3, pressure: 1 })).toEqual([]);
  });
});
