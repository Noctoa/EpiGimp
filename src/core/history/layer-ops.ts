import type { ImageDocument } from '../document/document';
import { Layer, type LayerId } from '../document/layer';
import { compositeAll, compositeLayers, fillBehind } from '../render/composite';
import { unionRect } from '../rect';
import { CompoundCommand, type Command } from './command';
import { AddLayerCommand, MoveLayerCommand, RemoveLayerCommand } from './layer-commands';

/**
 * Actions du panneau des couches (issue #9), chacune sous forme d'une commande
 * à passer à `History.execute`. Elles renvoient `null` quand l'action est impossible
 * (pas de couche en dessous, dernière couche…), pour que l'interface la désactive.
 */

const requireLayer = (doc: ImageDocument, id: LayerId): Layer => {
  const layer = doc.getLayer(id);
  if (!layer) throw new Error(`couche ${id} introuvable`);
  return layer;
};

/** Premier nom « Calque N » libre. */
export function nextLayerName(doc: ImageDocument): string {
  const names = new Set(doc.layers.map((l) => l.name));
  let n = doc.layers.length;
  while (names.has(`Calque ${n}`) || n === 0) n++;
  return `Calque ${n}`;
}

/** Couche transparente de la taille du canevas, au-dessus de la couche active. */
export function newLayerCommand(doc: ImageDocument): Command {
  return new AddLayerCommand(new Layer(doc.width, doc.height, { name: nextLayerName(doc) }));
}

/** Copie de la couche (pixels et propriétés), juste au-dessus d'elle. */
export function duplicateLayerCommand(doc: ImageDocument, id: LayerId): Command {
  const layer = requireLayer(doc, id);
  const copy = layer.clone({ name: `${layer.name} copie` });
  return new AddLayerCommand(copy, doc.indexOfLayer(id) + 1, 'Dupliquer le calque');
}

/** Supprime la couche ; impossible pour la dernière (les outils ont besoin d'une couche). */
export function removeLayerCommand(doc: ImageDocument, id: LayerId): Command | null {
  requireLayer(doc, id);
  return doc.layers.length > 1 ? new RemoveLayerCommand(doc, id) : null;
}

/** Monte (`+1`) ou descend (`-1`) la couche d'un cran. */
export function shiftLayerCommand(doc: ImageDocument, id: LayerId, delta: 1 | -1): Command | null {
  requireLayer(doc, id);
  const to = doc.indexOfLayer(id) + delta;
  if (to < 0 || to >= doc.layers.length) return null;
  return new MoveLayerCommand(id, to, delta > 0 ? 'Monter le calque' : 'Descendre le calque');
}

/** Place la couche à l'index `to` (glisser-déposer). */
export function moveLayerCommand(doc: ImageDocument, id: LayerId, to: number): Command | null {
  requireLayer(doc, id);
  if (to === doc.indexOfLayer(id) || to < 0 || to >= doc.layers.length) return null;
  return new MoveLayerCommand(id, to);
}

/**
 * Fusionne la couche avec celle du dessous, comme GIMP (« agrandie si nécessaire ») :
 * le résultat couvre les deux couches et garde le nom, l'opacité, le mode et la
 * visibilité de la couche du dessous. La couche du dessus y est composée avec sa
 * propre opacité.
 */
export function mergeDownCommand(doc: ImageDocument, id: LayerId): Command | null {
  const upper = requireLayer(doc, id);
  const index = doc.indexOfLayer(id);
  const below = doc.layers[index - 1];
  if (!below) return null;

  const area = unionRect(below.bounds, upper.bounds);
  // La couche du dessous sert de base telle quelle (ses pixels, sans son opacité).
  const base = new Layer(below.width, below.height, {
    offsetX: below.offsetX,
    offsetY: below.offsetY,
    data: below.data,
  });
  const merged = new Layer(area.width, area.height, {
    ...below.props(),
    offsetX: area.x,
    offsetY: area.y,
    data: compositeLayers([base, upper], area),
  });
  return new CompoundCommand('Fusionner vers le bas', [
    new RemoveLayerCommand(doc, upper.id),
    new RemoveLayerCommand(doc, below.id),
    new AddLayerCommand(merged, index - 1),
  ]);
}

/**
 * Aplatit l'image : une seule couche opaque de la taille du canevas, composée des
 * couches visibles sur la couleur d'arrière-plan. Les couches masquées disparaissent.
 */
export function flattenImageCommand(doc: ImageDocument): Command | null {
  if (doc.layers.length === 0) return null;
  const data = compositeAll(doc);
  fillBehind(data, doc.background);
  const flat = new Layer(doc.width, doc.height, { name: 'Arrière-plan', data });
  // Du haut vers le bas : chaque suppression ne décale pas les suivantes.
  const removals = [...doc.layers].reverse().map((l) => new RemoveLayerCommand(doc, l.id));
  return new CompoundCommand("Aplatir l'image", [...removals, new AddLayerCommand(flat, 0)]);
}
