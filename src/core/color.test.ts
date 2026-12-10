import { describe, expect, it } from 'vitest';
import { colorEquals, fromHex, rgba, toHex } from './color';

describe('color', () => {
  it('clamps and rounds channels', () => {
    expect(rgba(300, -5, 12.6, 128.4)).toEqual({ r: 255, g: 0, b: 13, a: 128 });
  });

  it('defaults alpha to opaque and compares by value', () => {
    expect(colorEquals(rgba(1, 2, 3), { r: 1, g: 2, b: 3, a: 255 })).toBe(true);
    expect(colorEquals(rgba(1, 2, 3), rgba(1, 2, 3, 0))).toBe(false);
  });
});

describe('hex', () => {
  it('round-trips colours', () => {
    expect(toHex(rgba(255, 8, 171))).toBe('#ff08ab');
    expect(fromHex('#ff08ab')).toEqual(rgba(255, 8, 171));
    expect(fromHex('0F0')).toEqual(rgba(0, 255, 0));
    expect(fromHex('#12', 0)).toBeNull();
  });
});
