import { describe, expect, it } from 'vitest';
import { WHITE, rgba } from '../color';
import { ImageDocument } from '../document/document';
import { Layer } from '../document/layer';
import { compositeAll } from '../render/composite';
import { History } from './history';
import {
  duplicateLayerCommand,
  flattenImageCommand,
  mergeDownCommand,
  moveLayerCommand,
  newLayerCommand,
  nextLayerName,
  removeLayerCommand,
  shiftLayerCommand,
} from './layer-ops';

/** Fond blanc 10 × 10, une couche rouge à 50 % décalée, une couche bleue masquée. */
function setup() {
  const doc = ImageDocument.create({ width: 10, height: 10 });
  doc.addLayer(
    new Layer(4, 4, {
      name: 'Rouge',
      offsetX: 8,
      offsetY: -2,
      opacity: 0.5,
      fill: rgba(255, 0, 0),
    }),
  );
  doc.addLayer(new Layer(10, 10, { name: 'Bleu', visible: false, fill: rgba(0, 0, 255) }));
  const history = new History(doc);
  return { doc, history };
}

/** État complet du document, pour vérifier qu'une annulation est exacte. */
const snapshot = (doc: ImageDocument) => ({
  layers: doc.layers.map((l) => ({ id: l.id, ...l.props(), w: l.width, data: [...l.data] })),
  active: doc.activeLayerId,
  image: [...compositeAll(doc)],
});

describe('layer operations', () => {
  it('names new layers with the first free number', () => {
    const { doc, history } = setup();
    expect(nextLayerName(doc)).toBe('Calque 3');
    history.execute(newLayerCommand(doc));
    const added = doc.activeLayer!;
    expect(added.name).toBe('Calque 3');
    expect([added.width, added.height]).toEqual([10, 10]);
    expect(added.data.every((v) => v === 0)).toBe(true);
    expect(nextLayerName(doc)).toBe('Calque 4');
  });

  it('duplicates a layer just above it, pixels and properties included', () => {
    const { doc, history } = setup();
    const red = doc.layers[1]!;
    history.execute(duplicateLayerCommand(doc, red.id));
    const copy = doc.layers[2]!;
    expect(copy.id).not.toBe(red.id);
    expect(copy.name).toBe('Rouge copie');
    expect({ ...copy.props(), name: '' }).toEqual({ ...red.props(), name: '' });
    expect(copy.data).toEqual(red.data);
    expect(copy.data).not.toBe(red.data);
    expect(doc.activeLayerId).toBe(copy.id);
    expect(history.entries.at(-1)!.label).toBe('Dupliquer le calque');
  });

  it('never removes the last layer', () => {
    const doc = ImageDocument.create({ width: 2, height: 2 });
    expect(removeLayerCommand(doc, doc.layers[0]!.id)).toBeNull();
    const { doc: doc2 } = setup();
    expect(removeLayerCommand(doc2, doc2.layers[0]!.id)).not.toBeNull();
  });

  it('raises and lowers within bounds', () => {
    const { doc, history } = setup();
    const [bg, red, blue] = doc.layers;
    expect(shiftLayerCommand(doc, blue!.id, 1)).toBeNull();
    expect(shiftLayerCommand(doc, bg!.id, -1)).toBeNull();
    history.execute(shiftLayerCommand(doc, red!.id, 1)!);
    expect(doc.layers.map((l) => l.name)).toEqual(['Arrière-plan', 'Bleu', 'Rouge']);
    expect(history.entries.at(-1)!.label).toBe('Monter le calque');
    history.execute(moveLayerCommand(doc, red!.id, 0)!);
    expect(doc.layers[0]).toBe(red);
    expect(moveLayerCommand(doc, red!.id, 0)).toBeNull();
    expect(moveLayerCommand(doc, red!.id, 3)).toBeNull();
  });

  it('merges down into a layer covering both, keeping the lower properties', () => {
    const { doc, history } = setup();
    const before = compositeAll(doc);
    const [bg, red] = doc.layers;
    history.execute(mergeDownCommand(doc, red!.id)!);

    expect(doc.layers).toHaveLength(2);
    const merged = doc.layers[0]!;
    expect(merged.name).toBe('Arrière-plan');
    // Agrandie si nécessaire : le calque rouge dépassait en haut et à droite.
    expect(merged.bounds).toEqual({ x: 0, y: -2, width: 12, height: 12 });
    expect(doc.activeLayerId).toBe(merged.id);
    // Rouge à 50 % sur blanc ; transparent hors du fond, rouge à 50 % d'alpha.
    expect(merged.getPixel(9, 2)).toEqual({ r: 255, g: 128, b: 128, a: 255 });
    expect(merged.getPixel(11, 0)).toEqual({ r: 255, g: 0, b: 0, a: 128 });
    expect(merged.getPixel(0, 0)).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(merged.getPixel(0, 2)).toEqual(WHITE);
    // L'image visible ne change pas.
    expect(compositeAll(doc)).toEqual(before);
    expect(bg!.width).toBe(10);
  });

  it('applies the lower layer opacity only once after merging', () => {
    const doc = new ImageDocument(1, 1);
    doc.addLayer(new Layer(1, 1, { opacity: 0.5, fill: rgba(0, 0, 0) }));
    doc.addLayer(new Layer(1, 1, { fill: rgba(0, 0, 0, 0) }));
    const history = new History(doc);
    history.execute(mergeDownCommand(doc, doc.layers[1]!.id)!);
    expect(doc.layers[0]!.opacity).toBe(0.5);
    expect(doc.layers[0]!.getPixel(0, 0)).toEqual(rgba(0, 0, 0));
  });

  it('cannot merge the bottom layer', () => {
    const { doc } = setup();
    expect(mergeDownCommand(doc, doc.layers[0]!.id)).toBeNull();
  });

  it('flattens visible layers onto the background color', () => {
    const { doc, history } = setup();
    doc.setColors({ background: rgba(0, 255, 0) });
    doc.setLayerProps(doc.layers[0]!.id, { visible: false });
    history.execute(flattenImageCommand(doc)!);
    expect(doc.layers).toHaveLength(1);
    const flat = doc.layers[0]!;
    expect(flat.name).toBe('Arrière-plan');
    expect(flat.bounds).toEqual(doc.bounds);
    // Fond masqué : rouge à 50 % sur l'arrière-plan vert. Bleu masqué : ignoré.
    expect(flat.getPixel(9, 0)).toEqual({ r: 128, g: 127, b: 0, a: 255 });
    expect(flat.getPixel(0, 0)).toEqual(rgba(0, 255, 0));
    expect(doc.activeLayerId).toBe(flat.id);
  });

  it('undoes every operation exactly, and redoes it', () => {
    const ops = [
      (doc: ImageDocument) => newLayerCommand(doc),
      (doc: ImageDocument) => duplicateLayerCommand(doc, doc.layers[1]!.id),
      (doc: ImageDocument) => removeLayerCommand(doc, doc.layers[2]!.id)!,
      (doc: ImageDocument) => shiftLayerCommand(doc, doc.layers[0]!.id, 1)!,
      (doc: ImageDocument) => mergeDownCommand(doc, doc.layers[1]!.id)!,
      (doc: ImageDocument) => mergeDownCommand(doc, doc.layers[2]!.id)!,
      (doc: ImageDocument) => flattenImageCommand(doc)!,
    ];
    for (const op of ops) {
      const { doc, history } = setup();
      doc.setActiveLayer(doc.layers[1]!.id);
      const before = snapshot(doc);
      history.execute(op(doc));
      const after = snapshot(doc);
      history.undo();
      expect(snapshot(doc)).toEqual(before);
      history.redo();
      expect(snapshot(doc)).toEqual(after);
    }
  });
});
