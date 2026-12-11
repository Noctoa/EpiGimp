import { describe, expect, it } from 'vitest';
import { rgba } from '../color';
import { Layer } from '../document/layer';
import { layerThumbnail } from './thumbnail';

describe('layerThumbnail', () => {
  it('fits the box and keeps the aspect ratio', () => {
    expect(layerThumbnail(new Layer(400, 100), 40, 40)).toMatchObject({ width: 40, height: 10 });
    expect(layerThumbnail(new Layer(100, 400), 40, 40)).toMatchObject({ width: 10, height: 40 });
    expect(layerThumbnail(new Layer(1, 1000), 40, 40)).toMatchObject({ width: 1, height: 40 });
  });

  it('never upscales small layers', () => {
    expect(layerThumbnail(new Layer(8, 4), 40, 40)).toMatchObject({ width: 8, height: 4 });
  });

  it('averages colors weighted by alpha', () => {
    const layer = new Layer(80, 80, { fill: rgba(255, 0, 0) });
    // Moitié gauche transparente (noir transparent) : ne doit pas assombrir le rouge.
    layer.fill(rgba(0, 0, 0, 0), { x: 0, y: 0, width: 40, height: 80 });
    const t = layerThumbnail(layer, 1, 1);
    expect([...t.data]).toEqual([255, 0, 0, 128]);
  });
});
