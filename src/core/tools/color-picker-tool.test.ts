import { describe, expect, it } from 'vitest';
import { BLACK, WHITE, rgba } from '../color';
import { ImageDocument } from '../document/document';
import { Layer } from '../document/layer';
import { Editor } from '../editor';
import type { PointerInput } from './tool';

const input = (x: number, y: number, extra: Partial<PointerInput> = {}): PointerInput => ({
  x,
  y,
  pressure: 1,
  button: 'primary',
  shift: false,
  ctrl: false,
  alt: false,
  time: 0,
  ...extra,
});

function setup() {
  const doc = ImageDocument.create({ width: 20, height: 20 });
  const layer = doc.layers[0]!;
  layer.setPixel(3, 4, rgba(17, 133, 201));
  layer.setPixel(15, 15, rgba(250, 10, 90));
  const editor = new Editor(doc);
  editor.setActiveTool('picker');
  return { doc, layer, editor };
}

describe('ColorPickerTool', () => {
  it('picks a colour then repaints with exactly the same value (issue #7)', () => {
    const { doc, layer, editor } = setup();
    editor.pointerDown(input(3.4, 4.9));
    editor.pointerUp(input(3.4, 4.9));
    expect(doc.foreground).toEqual(rgba(17, 133, 201));

    editor.setActiveTool('pencil');
    editor.pointerDown(input(10.5, 10.5));
    editor.pointerUp(input(10.5, 10.5));
    expect(layer.getPixel(10, 10)).toEqual(layer.getPixel(3, 4));
  });

  it('sets the background with Ctrl + click, or by option', () => {
    const { doc, editor } = setup();
    editor.pointerDown(input(15, 15, { ctrl: true }));
    editor.pointerUp(input(15, 15));
    expect(doc.background).toEqual(rgba(250, 10, 90));
    expect(doc.foreground).toEqual(BLACK);

    editor.setToolOptions({ target: 'background' });
    editor.pointerDown(input(3, 4));
    editor.pointerUp(input(3, 4));
    expect(doc.background).toEqual(rgba(17, 133, 201));
  });

  it('keeps picking while dragging, and does not touch the history', () => {
    const { doc, editor } = setup();
    editor.pointerDown(input(0, 0));
    expect(doc.foreground).toEqual(WHITE);
    editor.pointerMove(input(15, 15));
    expect(doc.foreground).toEqual(rgba(250, 10, 90));
    editor.pointerUp(input(15, 15));
    editor.pointerMove(input(3, 4));
    expect(doc.foreground).toEqual(rgba(250, 10, 90));
    expect(editor.history.entries).toHaveLength(0);
  });

  it('samples the visible image by default, or only the active layer', () => {
    const { doc, editor } = setup();
    const top = new Layer(5, 5, { offsetX: 10, offsetY: 10 }); // transparente
    doc.addLayer(top);
    editor.pointerDown(input(15, 15));
    editor.pointerUp(input(15, 15));
    expect(doc.foreground).toEqual(rgba(250, 10, 90));
    editor.setToolOptions({ sampleMerged: false });
    editor.pointerDown(input(12, 12));
    editor.pointerUp(input(12, 12));
    expect(doc.foreground).toEqual(rgba(0, 0, 0, 0));
  });

  it('ignores clicks outside the canvas', () => {
    const { doc, editor } = setup();
    editor.pointerDown(input(-5, 3));
    expect(doc.foreground).toEqual(BLACK);
  });

  it('shows the averaging area only when radius > 0', () => {
    const { editor } = setup();
    expect(editor.getOverlay({ x: 2.3, y: 2.3 })).toBeNull();
    editor.setToolOptions({ radius: 3 });
    expect(editor.getOverlay({ x: 2.3, y: 2.3 })).toEqual({
      kind: 'circle',
      center: { x: 2.5, y: 2.5 },
      radius: 3.5,
    });
  });
});

describe('quick pick with Ctrl in paint tools', () => {
  it('picks the composite colour into the foreground instead of painting', () => {
    const { doc, layer, editor } = setup();
    editor.setActiveTool('brush');
    const before = layer.data.slice();
    editor.pointerDown(input(3, 4, { ctrl: true }));
    editor.pointerUp(input(3, 4));
    expect(doc.foreground).toEqual(rgba(17, 133, 201));
    expect(layer.data).toEqual(before);
    expect(editor.history.entries).toHaveLength(0);
  });
});
