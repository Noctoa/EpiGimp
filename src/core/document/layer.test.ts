import { describe, expect, it } from 'vitest';
import { TRANSPARENT, rgba } from '../color';
import { rect } from '../rect';
import { Layer } from './layer';

const RED = rgba(255, 0, 0);

describe('Layer', () => {
  it('starts fully transparent with sane defaults', () => {
    const layer = new Layer(3, 2);
    expect(layer.data).toHaveLength(3 * 2 * 4);
    expect(layer.data.every((v) => v === 0)).toBe(true);
    expect(layer.props()).toMatchObject({ opacity: 1, visible: true, blendMode: 'normal' });
  });

  it('rejects invalid sizes and mismatched buffers', () => {
    expect(() => new Layer(0, 10)).toThrow(RangeError);
    expect(() => new Layer(1.5, 10)).toThrow(RangeError);
    expect(() => new Layer(2, 2, { data: new Uint8ClampedArray(3) })).toThrow(RangeError);
  });

  it('gets and sets pixels in local coordinates, non premultiplied', () => {
    const layer = new Layer(4, 4);
    const c = rgba(200, 100, 50, 10);
    expect(layer.setPixel(2, 3, c)).toBe(true);
    expect(layer.getPixel(2, 3)).toEqual(c);
    expect(layer.data[layer.indexOf(2, 3)]).toBe(200);
  });

  it('ignores out-of-bounds access', () => {
    const layer = new Layer(2, 2);
    expect(layer.setPixel(2, 0, RED)).toBe(false);
    expect(layer.setPixel(-1, 0, RED)).toBe(false);
    expect(layer.setPixel(0.5, 0, RED)).toBe(false);
    expect(layer.getPixel(5, 5)).toEqual(TRANSPARENT);
  });

  it('fills a clipped area and reports it', () => {
    const layer = new Layer(4, 4);
    expect(layer.fill(RED, rect(2, 2, 10, 10))).toEqual(rect(2, 2, 2, 2));
    expect(layer.getPixel(3, 3)).toEqual(RED);
    expect(layer.getPixel(3, 1)).toEqual(TRANSPARENT);
    expect(layer.getPixel(1, 3)).toEqual(TRANSPARENT);
  });

  it('fills the whole layer from options', () => {
    const layer = new Layer(5, 3, { fill: RED });
    for (let y = 0; y < 3; y++)
      for (let x = 0; x < 5; x++) expect(layer.getPixel(x, y)).toEqual(RED);
  });

  it('clones deeply with a new id unless keepId', () => {
    const layer = new Layer(2, 2, { name: 'a', opacity: 0.5 });
    const copy = layer.clone();
    expect(copy.id).not.toBe(layer.id);
    expect(copy.props()).toEqual(layer.props());
    copy.setPixel(0, 0, RED);
    expect(layer.getPixel(0, 0)).toEqual(TRANSPARENT);
    expect(layer.clone({ keepId: true }).id).toBe(layer.id);
  });

  it('never reuses an id that was forced', () => {
    const forced = new Layer(1, 1, {}, 10_000);
    expect(new Layer(1, 1).id).toBeGreaterThan(forced.id);
  });
});
