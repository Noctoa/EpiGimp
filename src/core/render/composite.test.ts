import { describe, expect, it } from 'vitest';
import { WHITE, rgba, type Rgba } from '../color';
import { ImageDocument } from '../document/document';
import { Layer } from '../document/layer';
import { rect } from '../rect';
import { compositeAll, compositeRect } from './composite';

const RED = rgba(255, 0, 0);

function pixel(out: Uint8ClampedArray, doc: ImageDocument, x: number, y: number): Rgba {
  const i = (y * doc.width + x) * 4;
  return { r: out[i]!, g: out[i + 1]!, b: out[i + 2]!, a: out[i + 3]! };
}

describe('compositeRect', () => {
  it('yields transparency without visible layers', () => {
    const doc = ImageDocument.create({ width: 2, height: 2 });
    doc.setLayerProps(doc.layers[0]!.id, { visible: false });
    const out = new Uint8ClampedArray(16).fill(42);
    compositeRect(doc, doc.bounds, out);
    expect([...out].every((v) => v === 0)).toBe(true);
  });

  it('copies a single opaque layer', () => {
    const doc = ImageDocument.create({ width: 3, height: 2 });
    doc.layers[0]!.setPixel(1, 1, RED);
    const out = compositeAll(doc);
    expect(pixel(out, doc, 1, 1)).toEqual(RED);
    expect(pixel(out, doc, 0, 0)).toEqual(WHITE);
  });

  it('stacks layers bottom to top', () => {
    const doc = ImageDocument.create({ width: 2, height: 2 });
    doc.addLayer(new Layer(2, 2, { fill: RED }));
    expect(pixel(compositeAll(doc), doc, 0, 0)).toEqual(RED);
  });

  it('applies layer opacity over an opaque background', () => {
    const doc = ImageDocument.create({ width: 1, height: 1 });
    doc.addLayer(new Layer(1, 1, { fill: rgba(0, 0, 0), opacity: 0.5 }));
    // 255 * 0.5 + 0 * 0.5 = 127.5 → arrondi par Uint8ClampedArray
    expect(pixel(compositeAll(doc), doc, 0, 0)).toEqual({ r: 128, g: 128, b: 128, a: 255 });
  });

  it('keeps straight (non premultiplied) color for semi-transparent results', () => {
    const doc = new ImageDocument(1, 1);
    doc.addLayer(new Layer(1, 1, { fill: rgba(200, 100, 50, 128) }));
    expect(pixel(compositeAll(doc), doc, 0, 0)).toEqual({ r: 200, g: 100, b: 50, a: 128 });
  });

  it('combines two semi-transparent layers (source-over)', () => {
    const doc = new ImageDocument(1, 1);
    doc.addLayer(new Layer(1, 1, { fill: rgba(255, 0, 0, 128) }));
    doc.addLayer(new Layer(1, 1, { fill: rgba(0, 0, 255, 128) }));
    const p = pixel(compositeAll(doc), doc, 0, 0);
    // as = 0.502, ad = 0.502 → ao ≈ 0.752 ; r = 255 * 0.502*0.498 / 0.752 ≈ 85
    expect(p.a).toBe(192);
    expect(p.r).toBeCloseTo(85, -0.5);
    expect(p.b).toBeCloseTo(170, -0.5);
    expect(p.g).toBe(0);
  });

  it('honours layer offsets and clips to the canvas', () => {
    const doc = new ImageDocument(4, 4);
    doc.addLayer(new Layer(3, 3, { fill: RED, offsetX: 2, offsetY: -1 }));
    const out = compositeAll(doc);
    expect(pixel(out, doc, 2, 0)).toEqual(RED);
    expect(pixel(out, doc, 3, 1)).toEqual(RED);
    expect(pixel(out, doc, 1, 0).a).toBe(0);
    expect(pixel(out, doc, 2, 2).a).toBe(0);
  });

  it('only writes inside the requested rect', () => {
    const doc = ImageDocument.create({ width: 4, height: 4 });
    const out = new Uint8ClampedArray(4 * 4 * 4).fill(7);
    compositeRect(doc, rect(1, 1, 2, 2), out);
    expect(pixel(out, doc, 1, 1)).toEqual(WHITE);
    expect(pixel(out, doc, 2, 2)).toEqual(WHITE);
    expect(pixel(out, doc, 0, 0)).toEqual({ r: 7, g: 7, b: 7, a: 7 });
    expect(pixel(out, doc, 3, 2)).toEqual({ r: 7, g: 7, b: 7, a: 7 });
  });

  it('rejects a wrongly sized buffer', () => {
    const doc = new ImageDocument(2, 2);
    expect(() => compositeRect(doc, doc.bounds, new Uint8ClampedArray(4))).toThrow(RangeError);
  });

  it('composites a 4000×3000 image fast enough for a first display', () => {
    const doc = ImageDocument.create({ width: 4000, height: 3000 });
    const top = new Layer(4000, 3000, { fill: rgba(10, 20, 30, 100) });
    doc.addLayer(top);
    const out = new Uint8ClampedArray(4000 * 3000 * 4);
    const t0 = performance.now();
    compositeRect(doc, doc.bounds, out);
    const elapsed = performance.now() - t0;
    expect(elapsed).toBeLessThan(1500); // garde-fou large, la CI peut être lente
  });
});
