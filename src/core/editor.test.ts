import { describe, expect, it, vi } from 'vitest';
import { ImageDocument } from './document/document';
import { Layer } from './document/layer';
import { Editor, UNTITLED } from './editor';
import { AddLayerCommand } from './history/layer-commands';

const input = (x: number, y: number) => ({
  x,
  y,
  pressure: 1,
  button: 'primary' as const,
  shift: false,
  ctrl: false,
  alt: false,
  time: 0,
});

describe('Editor document', () => {
  it('starts untitled and clean', () => {
    const editor = new Editor(ImageDocument.create({ width: 4, height: 4 }));
    expect(editor.file).toEqual({ name: UNTITLED, projectPath: null, exportPath: null });
    expect(editor.isDirty).toBe(false);
  });

  it('is dirty after a change and clean again once saved', () => {
    const editor = new Editor(ImageDocument.create({ width: 4, height: 4 }));
    editor.history.execute(new AddLayerCommand(new Layer(4, 4)));
    expect(editor.isDirty).toBe(true);
    editor.setFile({ name: 'a.epg', projectPath: '/a.epg' }, { clean: true });
    expect(editor.isDirty).toBe(false);
    expect(editor.file.projectPath).toBe('/a.epg');
    editor.undo();
    expect(editor.isDirty).toBe(true);
  });

  it('does not mark clean on export', () => {
    const editor = new Editor(ImageDocument.create({ width: 4, height: 4 }));
    editor.history.execute(new AddLayerCommand(new Layer(4, 4)));
    editor.setFile({ exportPath: '/a.png' });
    expect(editor.isDirty).toBe(true);
  });

  it('replaces the document with a fresh history', () => {
    const editor = new Editor(ImageDocument.create({ width: 4, height: 4 }));
    editor.history.execute(new AddLayerCommand(new Layer(4, 4)));
    const listener = vi.fn();
    editor.events.on('document', listener);
    const before = editor.docVersion;

    const next = ImageDocument.create({ width: 8, height: 2 });
    editor.setDocument(next, { name: 'b.png', exportPath: '/b.png' });

    expect(editor.doc).toBe(next);
    expect(editor.history.entries).toHaveLength(0);
    expect(editor.isDirty).toBe(false);
    expect(editor.file).toEqual({ name: 'b.png', projectPath: null, exportPath: '/b.png' });
    expect(editor.docVersion).toBe(before + 1);
    expect(listener).toHaveBeenCalledOnce();
  });

  it('cancels a stroke in progress when the document is replaced', () => {
    const doc = ImageDocument.create({ width: 16, height: 16 });
    const editor = new Editor(doc);
    const original = doc.layers[0]!.data.slice();
    editor.pointerDown(input(2, 2));
    editor.pointerMove(input(10, 10));
    expect(editor.gestureInProgress).toBe(true);

    editor.setDocument(ImageDocument.create({ width: 4, height: 4 }));
    expect(editor.gestureInProgress).toBe(false);
    expect(doc.layers[0]!.data).toEqual(original);
    // Le trait abandonné n'arrive pas dans le nouvel historique.
    editor.pointerUp(input(10, 10));
    expect(editor.history.entries).toHaveLength(0);
  });
});
