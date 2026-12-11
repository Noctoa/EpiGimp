import { describe, expect, it } from 'vitest';
import { BLACK, WHITE, rgba } from '../color';
import { ImageDocument } from '../document/document';
import { Layer } from '../document/layer';
import { Editor } from '../editor';
import type { PointerInput } from './tool';

const input = (x: number, y: number, pressure = 1): PointerInput => ({
  x,
  y,
  pressure,
  button: 'primary',
  shift: false,
  ctrl: false,
  alt: false,
  time: 0,
});

function setup(width = 300, height = 100) {
  const doc = ImageDocument.create({ width, height });
  const editor = new Editor(doc);
  return { doc, editor, layer: doc.layers[0]! };
}

describe('paint tools', () => {
  it('draws a continuous line from two distant pointer events (issue #6)', () => {
    const { editor, layer } = setup();
    editor.setToolOptions({ size: 4, hardness: 1, opacity: 1 }, 'brush');
    editor.pointerDown(input(10, 50.5));
    editor.pointerMove(input(290, 50.5));
    editor.pointerUp(input(290, 50.5));
    for (let x = 10; x <= 290; x++) expect(layer.getPixel(x, 50)).toEqual(BLACK);
  });

  it('gives a uniform semi-transparent stroke, without pearls', () => {
    const { editor, layer } = setup();
    editor.setToolOptions({ size: 20, hardness: 0.3, opacity: 0.5 }, 'brush');
    editor.pointerDown(input(10, 50.5));
    // Mouvements rapides et irréguliers.
    for (const x of [37, 41, 120, 121, 122, 200, 290]) editor.pointerMove(input(x, 50.5));
    editor.pointerUp(input(290, 50.5));
    for (const row of [50, 54, 57]) {
      const values: number[] = [];
      for (let x = 30; x <= 270; x++) values.push(layer.getPixel(x, row).r);
      const spread = Math.max(...values) - Math.min(...values);
      expect(spread, `ligne ${row}`).toBeLessThanOrEqual(row === 50 ? 0 : 3);
    }
  });

  it('records one history step per stroke', () => {
    const { editor } = setup();
    for (let i = 0; i < 3; i++) {
      editor.pointerDown(input(10, 10 + i * 20));
      editor.pointerMove(input(100, 10 + i * 20));
      editor.pointerUp(input(100, 10 + i * 20));
    }
    expect(editor.history.entries.map((e) => e.label)).toEqual(['Pinceau', 'Pinceau', 'Pinceau']);
  });

  it('uses the foreground colour, and the eraser makes pixels transparent', () => {
    const { doc, editor, layer } = setup();
    doc.swapColors(); // premier plan blanc
    editor.pointerDown(input(50, 50));
    editor.pointerUp(input(50, 50));
    expect(layer.getPixel(50, 50)).toEqual(WHITE);

    editor.setActiveTool('eraser');
    editor.pointerDown(input(50, 50));
    editor.pointerUp(input(50, 50));
    expect(layer.getPixel(50, 50).a).toBe(0);
    // Blanc sur blanc ne change aucun pixel : pas d'étape « Pinceau ».
    expect(editor.history.entries.map((e) => e.label)).toEqual(['Gomme']);
  });

  it('scales size with pen pressure when enabled', () => {
    const { editor, layer } = setup();
    editor.setToolOptions({ size: 40, hardness: 1, pressureSize: true }, 'brush');
    editor.pointerDown(input(50, 50, 0.1)); // diamètre 4
    editor.pointerUp(input(50, 50, 0.1));
    expect(layer.getPixel(50, 50)).toEqual(BLACK);
    expect(layer.getPixel(50, 58)).toEqual(WHITE);
  });

  it('ignores non-primary buttons and missing active layer', () => {
    const { doc, editor, layer } = setup();
    editor.pointerDown({ ...input(50, 50), button: 'secondary' });
    editor.pointerUp(input(50, 50));
    expect(layer.getPixel(50, 50)).toEqual(WHITE);
    doc.setActiveLayer(null);
    editor.pointerDown(input(50, 50));
    editor.pointerUp(input(50, 50));
    expect(editor.history.entries).toHaveLength(0);
  });

  it('shows a circle overlay matching the stamped shape', () => {
    const { editor } = setup();
    expect(editor.getOverlay({ x: 1.3, y: 2.7 })).toEqual({
      kind: 'circle',
      center: { x: 1.3, y: 2.7 },
      radius: 10,
    });
    editor.setActiveTool('pencil');
    editor.setToolOptions({ size: 9 });
    // Crayon : même calage sur la grille que les tampons.
    expect(editor.getOverlay({ x: 1.3, y: 2.7 })).toEqual({
      kind: 'circle',
      center: { x: 1.5, y: 2.5 },
      radius: 4.5,
    });
    expect(editor.getOverlay(null)).toBeNull();
  });

  it('draws a round pencil stroke whose edge stays within the circle', () => {
    const { editor, layer } = setup(200, 100);
    editor.setActiveTool('pencil');
    editor.setToolOptions({ size: 21 });
    editor.pointerDown(input(100.5, 50.5));
    editor.pointerUp(input(100.5, 50.5));
    // Disque de rayon 10.5 centré sur le pixel (100, 50).
    expect(layer.getPixel(100, 40)).toEqual(BLACK);
    expect(layer.getPixel(110, 50)).toEqual(BLACK);
    expect(layer.getPixel(108, 42)).toEqual(WHITE); // coin du carré englobant
    expect(layer.getPixel(100, 39)).toEqual(WHITE);
  });
});

describe('Editor', () => {
  it('cancels the current stroke on undo instead of undoing the previous step', () => {
    const { editor, layer } = setup();
    editor.pointerDown(input(20, 20));
    editor.pointerUp(input(20, 20));
    editor.pointerDown(input(80, 80));
    editor.pointerMove(input(90, 80));
    expect(editor.gestureInProgress).toBe(true);
    editor.undo();
    expect(editor.gestureInProgress).toBe(false);
    expect(layer.getPixel(85, 80)).toEqual(WHITE);
    expect(layer.getPixel(20, 20)).toEqual(BLACK);
    expect(editor.history.entries).toHaveLength(1);
  });

  it('commits the current stroke when switching tools', () => {
    const { editor } = setup();
    editor.pointerDown(input(20, 20));
    editor.setActiveTool('pencil');
    expect(editor.history.entries).toHaveLength(1);
    expect(editor.activeTool.id).toBe('pencil');
  });

  it('notifies tool and option changes', () => {
    const { editor } = setup();
    let calls = 0;
    editor.events.on('tools', () => calls++);
    editor.setActiveTool('eraser');
    editor.setActiveTool('eraser');
    editor.setToolOptions({ size: 99 });
    expect(calls).toBe(2);
    expect(editor.getTool('eraser')!.options).toMatchObject({ size: 99 });
    expect(() => editor.setActiveTool('nope')).toThrow();
  });
});

describe('alpha lock', () => {
  it('paints color only where the layer already has alpha', () => {
    const doc = new ImageDocument(20, 10);
    const layer = new Layer(20, 10, { lockAlpha: true });
    layer.fill(rgba(0, 0, 255, 100), { x: 0, y: 0, width: 10, height: 10 });
    doc.addLayer(layer);
    const editor = new Editor(doc);
    editor.setToolOptions({ size: 6, hardness: 1, opacity: 1 }, 'brush');
    editor.pointerDown(input(2, 5.5));
    editor.pointerMove(input(18, 5.5));
    editor.pointerUp(input(18, 5.5));
    expect(layer.getPixel(5, 5)).toEqual(rgba(0, 0, 0, 100));
    expect(layer.getPixel(15, 5)).toEqual(rgba(0, 0, 0, 0));
  });

  it('makes the eraser paint the background color instead of erasing', () => {
    const doc = ImageDocument.create({ width: 20, height: 10, fill: rgba(0, 0, 0) });
    doc.setLayerProps(doc.layers[0]!.id, { lockAlpha: true });
    doc.setColors({ background: rgba(255, 0, 0) });
    const editor = new Editor(doc);
    editor.setActiveTool('eraser');
    editor.setToolOptions({ size: 6, hardness: 1, opacity: 1 });
    editor.pointerDown(input(10, 5.5));
    editor.pointerUp(input(10, 5.5));
    expect(doc.layers[0]!.getPixel(10, 5)).toEqual(rgba(255, 0, 0));
  });
});
