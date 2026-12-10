import { describe, expect, it, vi } from 'vitest';
import { BLACK, TRANSPARENT, WHITE, rgba } from '../color';
import { rect } from '../rect';
import { ImageDocument } from './document';
import { Layer } from './layer';

const RED = rgba(255, 0, 0);
const BLUE = rgba(0, 0, 255);

function collect(doc: ImageDocument) {
  const pixels = vi.fn();
  const layers = vi.fn();
  const active = vi.fn();
  doc.events.on('pixels', pixels);
  doc.events.on('layers', layers);
  doc.events.on('activeLayer', active);
  return { pixels, layers, active };
}

describe('ImageDocument.create', () => {
  it('creates a white background layer by default', () => {
    const doc = ImageDocument.create({ width: 8, height: 6 });
    expect(doc.layers).toHaveLength(1);
    const bg = doc.layers[0]!;
    expect(bg.name).toBe('Arrière-plan');
    expect([bg.width, bg.height]).toEqual([8, 6]);
    expect(bg.getPixel(7, 5)).toEqual(WHITE);
    expect(doc.activeLayer).toBe(bg);
    expect([doc.foreground, doc.background]).toEqual([BLACK, WHITE]);
  });

  it.each([
    ['transparent', TRANSPARENT],
    ['foreground', RED],
    ['background', BLUE],
  ] as const)('supports %s fill', (fill, expected) => {
    const doc = ImageDocument.create({
      width: 2,
      height: 2,
      fill,
      foreground: RED,
      background: BLUE,
    });
    expect(doc.layers[0]!.getPixel(1, 1)).toEqual(expected);
  });

  it('rejects invalid sizes', () => {
    expect(() => ImageDocument.create({ width: -1, height: 10 })).toThrow(RangeError);
  });
});

describe('ImageDocument layers', () => {
  it('adds layers above the active one and activates them', () => {
    const doc = ImageDocument.create({ width: 4, height: 4 });
    const bg = doc.layers[0]!;
    const a = new Layer(4, 4, { name: 'a' });
    const b = new Layer(4, 4, { name: 'b' });
    doc.addLayer(a);
    doc.setActiveLayer(bg.id);
    doc.addLayer(b);
    expect(doc.layers.map((l) => l.name)).toEqual(['Arrière-plan', 'b', 'a']);
    expect(doc.activeLayerId).toBe(b.id);
  });

  it('emits events when adding a layer', () => {
    const doc = new ImageDocument(4, 4);
    const ev = collect(doc);
    const layer = new Layer(2, 2, { offsetX: 3, offsetY: 3 });
    doc.addLayer(layer);
    expect(ev.layers).toHaveBeenCalledWith({ kind: 'added', layerId: layer.id, index: 0 });
    expect(ev.active).toHaveBeenCalledWith({ layerId: layer.id });
    // Seule la partie visible dans le canevas est signalée.
    expect(ev.pixels).toHaveBeenCalledWith({ layerId: layer.id, rect: rect(3, 3, 1, 1) });
  });

  it('refuses duplicates and bad indices', () => {
    const doc = new ImageDocument(4, 4);
    const layer = new Layer(4, 4);
    doc.addLayer(layer);
    expect(() => doc.addLayer(layer)).toThrow();
    expect(() => doc.addLayer(new Layer(4, 4), 5)).toThrow(RangeError);
    expect(() => doc.moveLayer(layer.id, 1)).toThrow(RangeError);
    expect(() => doc.setActiveLayer(9999)).toThrow();
  });

  it('removes a layer, returns its position and activates the one below', () => {
    const doc = ImageDocument.create({ width: 4, height: 4 });
    const bg = doc.layers[0]!;
    const top = new Layer(4, 4);
    doc.addLayer(top);
    const removed = doc.removeLayer(top.id);
    expect(removed).toEqual({ layer: top, index: 1 });
    expect(doc.activeLayerId).toBe(bg.id);
    doc.removeLayer(bg.id);
    expect(doc.layers).toHaveLength(0);
    expect(doc.activeLayer).toBeNull();
  });

  it('can re-insert a removed layer at its old index (undo)', () => {
    const doc = ImageDocument.create({ width: 4, height: 4 });
    const mid = new Layer(4, 4, { name: 'mid' });
    doc.addLayer(mid);
    doc.addLayer(new Layer(4, 4, { name: 'top' }));
    const { layer, index } = doc.removeLayer(mid.id);
    doc.addLayer(layer, index);
    expect(doc.layers.map((l) => l.name)).toEqual(['Arrière-plan', 'mid', 'top']);
  });

  it('moves layers', () => {
    const doc = new ImageDocument(4, 4);
    const [a, b, c] = ['a', 'b', 'c'].map((name) => new Layer(4, 4, { name })) as [
      Layer,
      Layer,
      Layer,
    ];
    doc.addLayer(a);
    doc.addLayer(b);
    doc.addLayer(c);
    const ev = collect(doc);
    doc.moveLayer(c.id, 0);
    expect(doc.layers.map((l) => l.name)).toEqual(['c', 'a', 'b']);
    expect(ev.layers).toHaveBeenCalledWith({ kind: 'moved', layerId: c.id, from: 2, to: 0 });
  });

  it('updates props, clamps opacity and returns previous values', () => {
    const doc = ImageDocument.create({ width: 4, height: 4 });
    const layer = doc.layers[0]!;
    const ev = collect(doc);
    const previous = doc.setLayerProps(layer.id, { opacity: 2, name: 'x', visible: true });
    expect(layer.opacity).toBe(1);
    expect(previous).toEqual({ name: 'Arrière-plan' });
    expect(ev.layers).toHaveBeenCalledWith({ kind: 'props', layerId: layer.id, changed: ['name'] });
    expect(ev.pixels).not.toHaveBeenCalled();

    doc.setLayerProps(layer.id, { opacity: 0.25 });
    expect(layer.opacity).toBe(0.25);
    expect(ev.pixels).toHaveBeenCalledWith({ layerId: layer.id, rect: rect(0, 0, 4, 4) });
  });

  it('dirties both old and new positions when a layer moves', () => {
    const doc = new ImageDocument(10, 10);
    const layer = new Layer(2, 2);
    doc.addLayer(layer);
    const ev = collect(doc);
    doc.setLayerProps(layer.id, { offsetX: 5 });
    expect(ev.pixels.mock.calls.map(([p]) => p.rect)).toEqual([rect(0, 0, 2, 2), rect(5, 0, 2, 2)]);
  });

  it('does nothing when props do not change', () => {
    const doc = ImageDocument.create({ width: 4, height: 4 });
    const ev = collect(doc);
    doc.setLayerProps(doc.layers[0]!.id, { visible: true, opacity: 1 });
    expect(ev.layers).not.toHaveBeenCalled();
  });
});

describe('ImageDocument pixels', () => {
  it('reports dirty rects in document coordinates, clipped to the canvas', () => {
    const doc = new ImageDocument(10, 10);
    const layer = new Layer(5, 5, { offsetX: 8, offsetY: 2 });
    doc.addLayer(layer);
    const ev = collect(doc);
    layer.setPixel(1, 1, RED);
    doc.notifyPixelsChanged(layer.id, rect(1, 1, 1, 1));
    expect(ev.pixels).toHaveBeenCalledWith({ layerId: layer.id, rect: rect(9, 3, 1, 1) });

    ev.pixels.mockClear();
    doc.notifyPixelsChanged(layer.id, rect(3, 0, 2, 2)); // entièrement hors canevas
    expect(ev.pixels).not.toHaveBeenCalled();
  });

  it('unsubscribes listeners', () => {
    const doc = new ImageDocument(2, 2);
    const listener = vi.fn();
    const off = doc.events.on('activeLayer', listener);
    off();
    doc.addLayer(new Layer(2, 2));
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('ImageDocument colors', () => {
  it('swaps, resets and only emits on change', () => {
    const doc = new ImageDocument(2, 2, { foreground: RED, background: BLUE });
    const listener = vi.fn();
    doc.events.on('colors', listener);
    doc.swapColors();
    expect([doc.foreground, doc.background]).toEqual([BLUE, RED]);
    doc.resetColors();
    expect([doc.foreground, doc.background]).toEqual([BLACK, WHITE]);
    doc.setColors({ foreground: BLACK });
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe('ImageDocument.clone', () => {
  it('deep-copies layers, keeping ids and active layer', () => {
    const doc = ImageDocument.create({ width: 3, height: 3 });
    doc.addLayer(new Layer(3, 3, { name: 'top' }));
    const copy = doc.clone();
    expect(copy.layers.map((l) => l.id)).toEqual(doc.layers.map((l) => l.id));
    expect(copy.activeLayerId).toBe(doc.activeLayerId);
    copy.layers[0]!.setPixel(0, 0, RED);
    expect(doc.layers[0]!.getPixel(0, 0)).toEqual(WHITE);
  });

  it('does not share listeners', () => {
    const doc = ImageDocument.create({ width: 3, height: 3 });
    const listener = vi.fn();
    doc.events.on('colors', listener);
    doc.clone().swapColors();
    expect(listener).not.toHaveBeenCalled();
  });
});
