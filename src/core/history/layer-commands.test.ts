import { describe, expect, it } from 'vitest';
import { ImageDocument } from '../document/document';
import { Layer } from '../document/layer';
import { History } from './history';
import {
  AddLayerCommand,
  MoveLayerCommand,
  RemoveLayerCommand,
  SetLayerPropsCommand,
} from './layer-commands';

function setup() {
  const doc = ImageDocument.create({ width: 4, height: 4 });
  const history = new History(doc);
  return { doc, history, bg: doc.layers[0]! };
}

const names = (doc: ImageDocument) => doc.layers.map((l) => l.name);

describe('layer commands', () => {
  it('adds a layer and undoes it, restoring the active layer', () => {
    const { doc, history, bg } = setup();
    const cmd = new AddLayerCommand(new Layer(4, 4, { name: 'a' }));
    expect(cmd.byteSize).toBe(64);
    history.execute(cmd);
    expect(names(doc)).toEqual(['Arrière-plan', 'a']);
    history.undo();
    expect(names(doc)).toEqual(['Arrière-plan']);
    expect(doc.activeLayerId).toBe(bg.id);
    history.redo();
    expect(names(doc)).toEqual(['Arrière-plan', 'a']);
  });

  it('removes a layer and re-inserts it at the same place, with its pixels', () => {
    const { doc, history } = setup();
    const mid = new Layer(4, 4, { name: 'mid' });
    history.execute(new AddLayerCommand(mid));
    const top = new Layer(4, 4, { name: 'top' });
    history.execute(new AddLayerCommand(top));
    mid.data[0] = 99;
    history.execute(new RemoveLayerCommand(doc, mid.id));
    expect(names(doc)).toEqual(['Arrière-plan', 'top']);
    history.undo();
    expect(names(doc)).toEqual(['Arrière-plan', 'mid', 'top']);
    expect(doc.getLayer(mid.id)!.data[0]).toBe(99);
    expect(doc.activeLayerId).toBe(top.id);
  });

  it('restores the active layer when the removed layer was active', () => {
    const { doc, history } = setup();
    const a = new Layer(4, 4);
    history.execute(new AddLayerCommand(a));
    history.execute(new RemoveLayerCommand(doc, a.id));
    history.undo();
    expect(doc.activeLayerId).toBe(a.id);
  });

  it('moves a layer and back', () => {
    const { doc, history } = setup();
    history.execute(new AddLayerCommand(new Layer(4, 4, { name: 'a' })));
    const b = new Layer(4, 4, { name: 'b' });
    history.execute(new AddLayerCommand(b));
    history.execute(new MoveLayerCommand(b.id, 0));
    expect(names(doc)).toEqual(['b', 'Arrière-plan', 'a']);
    history.undo();
    expect(names(doc)).toEqual(['Arrière-plan', 'a', 'b']);
  });

  it('changes props with a meaningful label and undoes them', () => {
    const { doc, history, bg } = setup();
    history.execute(new SetLayerPropsCommand(bg.id, { visible: false }));
    expect(history.entries[0]!.label).toBe('Visibilité du calque');
    expect(bg.visible).toBe(false);
    history.undo();
    expect(bg.visible).toBe(true);
    expect(doc.layers[0]).toBe(bg);
  });

  it('merges a continuous opacity drag into a single step', () => {
    const { history, bg } = setup();
    for (const opacity of [0.9, 0.7, 0.5, 0.3]) {
      history.execute(new SetLayerPropsCommand(bg.id, { opacity }, 'opacity-drag'));
    }
    expect(history.entries).toHaveLength(1);
    expect(bg.opacity).toBe(0.3);
    history.undo();
    expect(bg.opacity).toBe(1);
    history.redo();
    expect(bg.opacity).toBe(0.3);
  });

  it('does not merge without a key or across layers', () => {
    const { doc, history, bg } = setup();
    const other = new Layer(4, 4);
    doc.addLayer(other);
    history.execute(new SetLayerPropsCommand(bg.id, { opacity: 0.5 }));
    history.execute(new SetLayerPropsCommand(bg.id, { opacity: 0.4 }));
    history.execute(new SetLayerPropsCommand(bg.id, { opacity: 0.3 }, 'k'));
    history.execute(new SetLayerPropsCommand(other.id, { opacity: 0.3 }, 'k'));
    expect(history.entries).toHaveLength(4);
  });
});
