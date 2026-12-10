import { describe, expect, it, vi } from 'vitest';
import { rgba } from '../color';
import { ImageDocument } from '../document/document';
import type { Layer } from '../document/layer';
import { rect, type Rect } from '../rect';
import { History } from './history';
import { PixelTransaction, TILE_SIZE } from './pixels';

const RED = rgba(255, 0, 0);

/** Générateur pseudo-aléatoire déterministe (mulberry32). */
function prng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Simule un trait : une suite de petits tampons carrés le long d'un chemin aléatoire. */
function randomStroke(doc: ImageDocument, layer: Layer, rand: () => number) {
  const tx = new PixelTransaction(doc, layer.id);
  let x = Math.floor(rand() * layer.width);
  let y = Math.floor(rand() * layer.height);
  const color = rgba(rand() * 255, rand() * 255, rand() * 255, rand() * 255);
  const size = 1 + Math.floor(rand() * 12);
  for (let i = 0; i < 30; i++) {
    const stamp: Rect = rect(x - (size >> 1), y - (size >> 1), size, size);
    tx.touch(stamp);
    layer.fill(color, stamp);
    x += Math.round((rand() - 0.5) * 20);
    y += Math.round((rand() - 0.5) * 20);
  }
  return tx.commit('Pinceau');
}

describe('PixelTransaction / TilePatchCommand', () => {
  it('restores the original image exactly after 50 strokes undone (issue #5)', () => {
    const doc = ImageDocument.create({ width: 300, height: 200 });
    const layer = doc.layers[0]!;
    const rand = prng(42);
    // Image de départ non uniforme.
    for (let i = 0; i < layer.data.length; i++) layer.data[i] = Math.floor(rand() * 256);
    const original = layer.data.slice();
    const history = new History(doc);

    for (let i = 0; i < 50; i++) {
      const cmd = randomStroke(doc, layer, rand);
      if (cmd) history.push(cmd);
    }
    expect(history.entries.length).toBeGreaterThan(45);
    const painted = layer.data.slice();
    expect(painted).not.toEqual(original);

    while (history.undo());
    expect(layer.data).toEqual(original);

    while (history.redo());
    expect(layer.data).toEqual(painted);
  });

  it('copies each tile only once and stores only touched tiles', () => {
    const doc = ImageDocument.create({ width: 1000, height: 1000 });
    const layer = doc.layers[0]!;
    const tx = new PixelTransaction(doc, layer.id);
    for (let i = 0; i < 50; i++) tx.touch(rect(10, 10, 5, 5));
    tx.touch(rect(TILE_SIZE - 1, 0, 2, 1)); // chevauche 2 tuiles
    expect(tx.tileCount).toBe(2);
    layer.setPixel(10, 10, RED);
    const cmd = tx.commit('x')!;
    // La seconde tuile n'a pas changé : elle n'est pas conservée.
    expect(cmd.tileCount).toBe(1);
    expect(cmd.byteSize).toBe(TILE_SIZE * TILE_SIZE * 4 * 2);
  });

  it('handles partial tiles on the layer edges', () => {
    const doc = ImageDocument.create({ width: 70, height: 65 });
    const layer = doc.layers[0]!;
    const tx = new PixelTransaction(doc, layer.id);
    tx.touch(rect(60, 60, 100, 100));
    layer.fill(RED, rect(60, 60, 100, 100));
    const cmd = tx.commit('x')!;
    cmd.revert(doc);
    expect(layer.getPixel(69, 64)).toEqual(rgba(255, 255, 255));
    cmd.apply(doc);
    expect(layer.getPixel(69, 64)).toEqual(RED);
  });

  it('returns null when nothing changed', () => {
    const doc = ImageDocument.create({ width: 10, height: 10 });
    const tx = new PixelTransaction(doc, doc.layers[0]!.id);
    tx.touch(rect(0, 0, 10, 10));
    expect(tx.commit('x')).toBeNull();
  });

  it('aborts by restoring the touched tiles', () => {
    const doc = ImageDocument.create({ width: 10, height: 10 });
    const layer = doc.layers[0]!;
    const tx = new PixelTransaction(doc, layer.id);
    tx.touch(rect(2, 2, 3, 3));
    layer.fill(RED, rect(2, 2, 3, 3));
    const pixels = vi.fn();
    doc.events.on('pixels', pixels);
    tx.abort();
    expect(layer.getPixel(3, 3)).toEqual(rgba(255, 255, 255));
    expect(pixels).toHaveBeenCalled();
    expect(() => tx.commit('x')).toThrow();
  });

  it('notifies the renderer on undo/redo', () => {
    const doc = ImageDocument.create({ width: 200, height: 200 });
    const layer = doc.layers[0]!;
    const tx = new PixelTransaction(doc, layer.id);
    tx.touch(rect(100, 100, 1, 1));
    layer.setPixel(100, 100, RED);
    const cmd = tx.commit('x')!;
    const pixels = vi.fn();
    doc.events.on('pixels', pixels);
    cmd.revert(doc);
    expect(pixels).toHaveBeenCalledWith({ layerId: layer.id, rect: rect(64, 64, 64, 64) });
  });
});
