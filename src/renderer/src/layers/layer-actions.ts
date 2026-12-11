import {
  duplicateLayerCommand,
  flattenImageCommand,
  mergeDownCommand,
  newLayerCommand,
  removeLayerCommand,
  shiftLayerCommand,
  type Command,
  type Editor,
} from '@core/index';

export const LAYER_ACTIONS = [
  'layer-new',
  'layer-duplicate',
  'layer-delete',
  'layer-raise',
  'layer-lower',
  'layer-merge-down',
  'image-flatten',
] as const;

export type LayerAction = (typeof LAYER_ACTIONS)[number];

export const isLayerAction = (v: string): v is LayerAction =>
  (LAYER_ACTIONS as readonly string[]).includes(v);

/** Commande correspondant à l'action sur la couche active ; `null` si impossible. */
export function layerActionCommand(editor: Editor, action: LayerAction): Command | null {
  const { doc } = editor;
  if (action === 'layer-new') return newLayerCommand(doc);
  if (action === 'image-flatten') return flattenImageCommand(doc);
  const id = doc.activeLayerId;
  if (id === null) return null;
  switch (action) {
    case 'layer-duplicate':
      return duplicateLayerCommand(doc, id);
    case 'layer-delete':
      return removeLayerCommand(doc, id);
    case 'layer-raise':
      return shiftLayerCommand(doc, id, 1);
    case 'layer-lower':
      return shiftLayerCommand(doc, id, -1);
    case 'layer-merge-down':
      return mergeDownCommand(doc, id);
  }
}

/**
 * Peut-on faire l'action ? Sans construire la commande (la fusion et l'aplatissement
 * composent des pixels) : sert à griser les boutons à chaque rendu.
 */
export function canRunLayerAction(editor: Editor, action: LayerAction): boolean {
  const { doc } = editor;
  const index = doc.activeLayerId === null ? -1 : doc.indexOfLayer(doc.activeLayerId);
  switch (action) {
    case 'layer-new':
      return true;
    case 'image-flatten':
      return doc.layers.length > 0;
    case 'layer-duplicate':
      return index >= 0;
    case 'layer-delete':
      return index >= 0 && doc.layers.length > 1;
    case 'layer-raise':
      return index >= 0 && index < doc.layers.length - 1;
    case 'layer-lower':
    case 'layer-merge-down':
      return index > 0;
  }
}

/** Exécute l'action via l'historique (sans effet si elle est impossible). */
export function runLayerAction(editor: Editor, action: LayerAction): void {
  // Un trait en cours viserait une couche qui va peut-être disparaître.
  if (editor.gestureInProgress) editor.cancelGesture();
  const command = layerActionCommand(editor, action);
  if (command) editor.history.execute(command);
}
