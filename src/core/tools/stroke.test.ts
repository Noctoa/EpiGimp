import { describe, expect, it } from 'vitest';
import { BLACK, WHITE, rgba } from '../color';
import { ImageDocument } from '../document/document';
import { Layer } from '../document/layer';
import { History } from '../history/history';
import { Stroke, dabCoverage } from './stroke';

const hard = { radius: 5, hardness: 1, aliased: false };

describe('dabCoverage', () => {
  it('is full at the centre and zero outside', () => {
    expect(dabCoverage(0, hard)).toBe(1);
    expect(dabCoverage(6, hard)).toBe(0);
  });

  it('anti-aliases the edge of a hard brush', () => {
    expect(dabCoverage(5, hard)).toBeCloseTo(0.5);
  });

  it('decreases monotonically for a soft brush', () => {
    const soft = { radius: 10, hardness: 0, aliased: false };
    const values = [0, 2, 4, 6, 8, 10].map((d) => dabCoverage(d, soft));
    for (let i = 1; i < values.length; i++) expect(values[i]!).toBeLessThan(values[i - 1]!);
  });

  it('is binary for the pencil', () => {
    const pencil = { radius: 2, hardness: 1, aliased: true };
    expect([dabCoverage(1.99, pencil), dabCoverage(2.01, pencil)]).toEqual([1, 0]);
  });
});

describe('Stroke', () => {
  function setup(width = 40, height = 40) {
    const doc = ImageDocument.create({ width, height });
    return { doc, layer: doc.layers[0]!, history: new History(doc) };
  }

  it('paints with the given colour', () => {
    const { doc, layer } = setup();
    const s = new Stroke(doc, layer, { mode: 'paint', color: BLACK, opacity: 1, label: 'x' });
    s.dab(20, 20, hard);
    expect(layer.getPixel(20, 20)).toEqual(BLACK);
    expect(layer.getPixel(2, 2)).toEqual(WHITE);
  });

  it('does not build up opacity when dabs overlap (no pearls)', () => {
    const { doc, layer } = setup();
    const s = new Stroke(doc, layer, { mode: 'paint', color: BLACK, opacity: 0.5, label: 'x' });
    for (let i = 0; i < 20; i++) s.dab(20 + (i % 3) * 0.3, 20, hard);
    expect(layer.getPixel(20, 20)).toEqual(rgba(128, 128, 128));
  });

  it('erases towards transparency', () => {
    const { doc, layer } = setup();
    const s = new Stroke(doc, layer, { mode: 'erase', color: BLACK, opacity: 1, label: 'x' });
    s.dab(20, 20, hard);
    expect(layer.getPixel(20, 20).a).toBe(0);
    const half = new Stroke(doc, layer, { mode: 'erase', color: BLACK, opacity: 0.5, label: 'y' });
    half.dab(5, 5, { radius: 1, hardness: 1, aliased: true });
    expect(layer.getPixel(5, 5)).toEqual(rgba(255, 255, 255, 128));
  });

  it('paints a single pixel with a 1 px pencil', () => {
    const { doc, layer } = setup(5, 5);
    const s = new Stroke(doc, layer, { mode: 'paint', color: BLACK, opacity: 1, label: 'x' });
    s.dab(2.9, 2.1, { radius: 0.5, hardness: 1, aliased: true });
    let painted = 0;
    for (let y = 0; y < 5; y++)
      for (let x = 0; x < 5; x++) if (layer.getPixel(x, y).r === 0) painted++;
    expect(painted).toBe(1);
    expect(layer.getPixel(2, 2)).toEqual(BLACK);
  });

  it('respects layer offsets and ignores dabs outside the layer', () => {
    const doc = new ImageDocument(50, 50);
    const layer = new Layer(10, 10, { offsetX: 20, offsetY: 20 });
    doc.addLayer(layer);
    const s = new Stroke(doc, layer, { mode: 'paint', color: BLACK, opacity: 1, label: 'x' });
    s.dab(25, 25, { radius: 1, hardness: 1, aliased: true });
    s.dab(-100, -100, hard);
    expect(layer.getPixel(5, 5)).toEqual(BLACK);
  });

  it('commits a single history step and cancels cleanly', () => {
    const { doc, layer, history } = setup();
    const before = layer.data.slice();
    const s = new Stroke(doc, layer, { mode: 'paint', color: BLACK, opacity: 1, label: 'Pinceau' });
    for (let x = 5; x < 35; x++) s.dab(x, 20, hard);
    s.commit(history);
    expect(history.entries.map((e) => e.label)).toEqual(['Pinceau']);
    history.undo();
    expect(layer.data).toEqual(before);

    const c = new Stroke(doc, layer, { mode: 'paint', color: BLACK, opacity: 1, label: 'x' });
    c.dab(20, 20, hard);
    c.cancel();
    expect(layer.data).toEqual(before);
    expect(() => c.dab(1, 1, hard)).toThrow();
  });

  it('matches the exact coverage within 1/255 for large soft dabs (lookup table)', () => {
    const doc = new ImageDocument(200, 200);
    const layer = new Layer(200, 200);
    doc.addLayer(layer);
    const shape = { radius: 70.3, hardness: 0.2, aliased: false };
    const s = new Stroke(doc, layer, { mode: 'paint', color: BLACK, opacity: 1, label: 'x' });
    s.dab(100.2, 99.7, shape);
    let worst = 0;
    for (let y = 0; y < 200; y++) {
      for (let x = 0; x < 200; x++) {
        const d = Math.hypot(x + 0.5 - 100.2, y + 0.5 - 99.7);
        const expected = Math.round(dabCoverage(d, shape) * 255);
        worst = Math.max(worst, Math.abs(layer.getPixel(x, y).a - expected));
      }
    }
    expect(worst).toBeLessThanOrEqual(1);
  });
});
