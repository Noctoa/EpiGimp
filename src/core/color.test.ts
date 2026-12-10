import { describe, expect, it } from 'vitest';
import { colorEquals, rgba } from './color';

describe('color', () => {
  it('clamps and rounds channels', () => {
    expect(rgba(300, -5, 12.6, 128.4)).toEqual({ r: 255, g: 0, b: 13, a: 128 });
  });

  it('defaults alpha to opaque and compares by value', () => {
    expect(colorEquals(rgba(1, 2, 3), { r: 1, g: 2, b: 3, a: 255 })).toBe(true);
    expect(colorEquals(rgba(1, 2, 3), rgba(1, 2, 3, 0))).toBe(false);
  });
});
