import { describe, expect, it } from 'vitest';
import { colorEquals, fromHex, hsvToRgb, rgbToHsv, rgba, toHex } from './color';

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

describe('hsv', () => {
  it('converts primary colours', () => {
    expect(rgbToHsv(rgba(255, 0, 0))).toEqual({ h: 0, s: 1, v: 1 });
    expect(rgbToHsv(rgba(0, 255, 0)).h).toBe(120);
    expect(rgbToHsv(rgba(0, 0, 255)).h).toBe(240);
    expect(hsvToRgb({ h: 300, s: 1, v: 1 })).toEqual(rgba(255, 0, 255));
  });

  it('keeps the fallback hue for greys', () => {
    expect(rgbToHsv(rgba(128, 128, 128), 210)).toEqual({ h: 210, s: 0, v: 128 / 255 });
    expect(rgbToHsv(rgba(0, 0, 0), 42).h).toBe(42);
  });

  it('round-trips every 8-bit colour on a coarse grid exactly', () => {
    for (let r = 0; r < 256; r += 15) {
      for (let g = 0; g < 256; g += 17) {
        for (let b = 0; b < 256; b += 19) {
          const c = rgba(r, g, b, 77);
          expect(hsvToRgb(rgbToHsv(c), 77)).toEqual(c);
        }
      }
    }
  });

  it('wraps the hue and clamps s / v', () => {
    expect(hsvToRgb({ h: 360 + 120, s: 2, v: 1 })).toEqual(rgba(0, 255, 0));
    expect(hsvToRgb({ h: -120, s: 1, v: 1 })).toEqual(rgba(0, 0, 255));
  });
});
