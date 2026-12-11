import type { ImageDocument } from '../document/document';
import type { Layer, LayerId, LayerProps } from '../document/layer';
import type { Command } from './command';

/** Les couches retenues par une commande comptent dans la mémoire de l'historique. */
const layerBytes = (layer: Layer): number => layer.data.byteLength;

export class AddLayerCommand implements Command {
  readonly byteSize: number;
  private previousActive: LayerId | null = null;

  /** `index` : position d'insertion (par défaut au-dessus de la couche active). */
  constructor(
    private readonly layer: Layer,
    private index?: number,
    readonly label = 'Nouveau calque',
  ) {
    this.byteSize = layerBytes(layer);
  }

  apply(doc: ImageDocument): void {
    this.previousActive = doc.activeLayerId;
    this.index = doc.addLayer(this.layer, this.index);
  }

  revert(doc: ImageDocument): void {
    doc.removeLayer(this.layer.id);
    if (this.previousActive !== null && doc.getLayer(this.previousActive)) {
      doc.setActiveLayer(this.previousActive);
    }
  }
}

export class RemoveLayerCommand implements Command {
  readonly byteSize: number;
  private removed: { layer: Layer; index: number } | null = null;
  private wasActive = false;

  constructor(
    doc: ImageDocument,
    private readonly layerId: LayerId,
    readonly label = 'Supprimer le calque',
  ) {
    const layer = doc.getLayer(layerId);
    if (!layer) throw new Error(`couche ${layerId} introuvable`);
    this.byteSize = layerBytes(layer);
  }

  apply(doc: ImageDocument): void {
    this.wasActive = doc.activeLayerId === this.layerId;
    this.removed = doc.removeLayer(this.layerId);
  }

  revert(doc: ImageDocument): void {
    if (!this.removed) throw new Error('commande jamais appliquée');
    const active = doc.activeLayerId;
    doc.addLayer(this.removed.layer, this.removed.index);
    // addLayer active la couche réinsérée : on restaure l'état d'avant la suppression.
    if (!this.wasActive && active !== null) doc.setActiveLayer(active);
  }
}

export class MoveLayerCommand implements Command {
  readonly byteSize = 0;
  private from = -1;

  constructor(
    private readonly layerId: LayerId,
    private readonly to: number,
    readonly label = 'Déplacer le calque',
  ) {}

  apply(doc: ImageDocument): void {
    this.from = doc.indexOfLayer(this.layerId);
    doc.moveLayer(this.layerId, this.to);
  }

  revert(doc: ImageDocument): void {
    doc.moveLayer(this.layerId, this.from);
  }
}

const PROP_LABELS: Record<keyof LayerProps, string> = {
  name: 'Renommer le calque',
  opacity: 'Opacité du calque',
  visible: 'Visibilité du calque',
  blendMode: 'Mode du calque',
  lockAlpha: "Verrou de l'alpha",
  offsetX: 'Déplacer le calque',
  offsetY: 'Déplacer le calque',
};

export class SetLayerPropsCommand implements Command {
  readonly byteSize = 0;
  readonly label: string;
  private previous: Partial<LayerProps> = {};

  /**
   * `mergeKey` : deux commandes consécutives sur la même couche avec la même clé
   * fusionnent (ex. `'opacity-drag'` pendant le glissement d'un curseur).
   */
  constructor(
    private readonly layerId: LayerId,
    private props: Partial<LayerProps>,
    private readonly mergeKey?: string,
    label?: string,
  ) {
    const keys = Object.keys(props) as (keyof LayerProps)[];
    this.label = label ?? (keys.length === 1 ? PROP_LABELS[keys[0]!] : 'Propriétés du calque');
  }

  apply(doc: ImageDocument): void {
    this.previous = doc.setLayerProps(this.layerId, this.props);
  }

  revert(doc: ImageDocument): void {
    doc.setLayerProps(this.layerId, this.previous);
  }

  merge(next: Command): boolean {
    if (
      !(next instanceof SetLayerPropsCommand) ||
      this.mergeKey === undefined ||
      next.mergeKey !== this.mergeKey ||
      next.layerId !== this.layerId
    ) {
      return false;
    }
    // On garde les valeurs d'origine de `this` et les valeurs finales de `next`.
    this.props = { ...this.props, ...next.props };
    this.previous = { ...next.previous, ...this.previous };
    return true;
  }
}
