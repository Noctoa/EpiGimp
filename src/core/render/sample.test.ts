import { describe, expect, it } from 'vitest';
import { rgba } from '../color';
import { ImageDocument } from '../document/document';
import { Layer } from '../document/layer';
import { sampleColor } from './sample';

function setup() {
  const doc = ImageDocument.create({ width: 10, height: 10 });
  const top = new Layer(4, 4, { offsetX: 4, offsetY: 4, fill: rgba(0, 0, 255, 128) });
  doc.addLayer(top);
  return { doc, bg: doc.layers[0]!, top };
}

describe('sampleColor', () => {
  it('reads a single pixel of the active layer exactly', () => {
    const { doc, bg } = setup();
    bg.setPixel(1, 2, rgba(12, 34, 56, 78));
    doc.setActiveLayer(bg.id);
    expect(sampleColor(doc, 1.7, 2.2)).toEqual(rgba(12, 34, 56, 78));
  });

  it('honours the layer offset and returns transparency outside the layer', () => {
    const { doc } = setup(); // couche active : top
    expect(sampleColor(doc, 5, 5)).toEqual(rgba(0, 0, 255, 128));
    expect(sampleColor(doc, 1, 1)).toEqual(rgba(0, 0, 0, 0));
  });

  it('samples the composite image when merged', () => {
    const { doc } = setup();
    // Bleu à 50 % sur blanc.
    expect(sampleColor(doc, 5, 5, { merged: true })).toEqual(rgba(127, 127, 255, 255));
    expect(sampleColor(doc, 1, 1, { merged: true })).toEqual(rgba(255, 255, 255));
  });

  it('averages over a radius, weighting by alpha', () => {
    const doc = new ImageDocument(3, 3);
    const layer = new Layer(3, 3);
    doc.addLayer(layer);
    layer.setPixel(0, 0, rgba(255, 0, 0, 255));
    layer.setPixel(2, 2, rgba(0, 0, 255, 255));
    // 2 pixels opaques sur 9, les transparents n'assombrissent pas la couleur.
    expect(sampleColor(doc, 1, 1, { radius: 1 })).toEqual(rgba(128, 0, 128, 57));
  });

  it('clips the averaging square to the canvas', () => {
    const { doc, bg } = setup();
    doc.setActiveLayer(bg.id);
    expect(sampleColor(doc, 0, 0, { radius: 3 })).toEqual(rgba(255, 255, 255));
  });

  it('returns null outside the canvas or without a layer', () => {
    const { doc } = setup();
    expect(sampleColor(doc, -1, 0)).toBeNull();
    expect(sampleColor(doc, 10, 0)).toBeNull();
    doc.setActiveLayer(null);
    expect(sampleColor(doc, 1, 1)).toBeNull();
  });
});
