import { BLACK, WHITE, colorEquals, type Rgba } from '../color';
import { Emitter } from '../events';
import { intersectRect, isEmptyRect, translateRect, type Rect } from '../rect';
import { Layer, assertValidSize, clampOpacity, type LayerId, type LayerProps } from './layer';

export type BackgroundFill = 'white' | 'transparent' | 'foreground' | 'background' | Rgba;

export interface CreateDocumentOptions {
  width: number;
  height: number;
  /** Remplissage du calque de fond (blanc par défaut). */
  fill?: BackgroundFill;
  foreground?: Rgba;
  background?: Rgba;
}

export interface DocumentEvents {
  /** Des pixels ont changé ; `rect` en coordonnées du document, déjà limité au canevas. */
  pixels: { layerId: LayerId; rect: Rect };
  /** Pile de couches modifiée (ajout, suppression, ordre) ou propriétés d'une couche. */
  layers:
    | { kind: 'added'; layerId: LayerId; index: number }
    | { kind: 'removed'; layerId: LayerId; index: number }
    | { kind: 'moved'; layerId: LayerId; from: number; to: number }
    | { kind: 'props'; layerId: LayerId; changed: (keyof LayerProps)[] };
  activeLayer: { layerId: LayerId | null };
  colors: { foreground: Rgba; background: Rgba };
}

/**
 * Document image : dimensions du canevas, pile de couches et couleurs courantes.
 *
 * `layers[0]` est la couche du bas, la dernière est au-dessus. Toutes les mutations
 * passent par des méthodes qui émettent des événements, pour que le rendu ne redessine
 * que ce qui a changé. (Nommé `ImageDocument` pour ne pas masquer le type DOM `Document`.)
 */
export class ImageDocument {
  readonly events = new Emitter<DocumentEvents>();
  readonly width: number;
  readonly height: number;
  private readonly _layers: Layer[] = [];
  private _activeLayerId: LayerId | null = null;
  private _foreground: Rgba;
  private _background: Rgba;

  constructor(
    width: number,
    height: number,
    colors: { foreground?: Rgba; background?: Rgba } = {},
  ) {
    assertValidSize(width, height);
    this.width = width;
    this.height = height;
    this._foreground = colors.foreground ?? BLACK;
    this._background = colors.background ?? WHITE;
  }

  /** Document vierge avec un calque « Arrière-plan » couvrant le canevas. */
  static create(options: CreateDocumentOptions): ImageDocument {
    const colors: { foreground?: Rgba; background?: Rgba } = {};
    if (options.foreground) colors.foreground = options.foreground;
    if (options.background) colors.background = options.background;
    const doc = new ImageDocument(options.width, options.height, colors);
    const fill = doc.resolveFill(options.fill ?? 'white');
    doc.addLayer(new Layer(doc.width, doc.height, { name: 'Arrière-plan', fill }));
    return doc;
  }

  private resolveFill(fill: BackgroundFill): Rgba {
    switch (fill) {
      case 'white':
        return WHITE;
      case 'transparent':
        return { r: 0, g: 0, b: 0, a: 0 };
      case 'foreground':
        return this._foreground;
      case 'background':
        return this._background;
      default:
        return fill;
    }
  }

  get bounds(): Rect {
    return { x: 0, y: 0, width: this.width, height: this.height };
  }

  // --- Couches -------------------------------------------------------------

  /** Couches du bas vers le haut (lecture seule : utiliser les méthodes pour modifier). */
  get layers(): readonly Layer[] {
    return this._layers;
  }

  get activeLayerId(): LayerId | null {
    return this._activeLayerId;
  }

  get activeLayer(): Layer | null {
    return this._activeLayerId === null ? null : (this.getLayer(this._activeLayerId) ?? null);
  }

  getLayer(id: LayerId): Layer | undefined {
    return this._layers.find((l) => l.id === id);
  }

  indexOfLayer(id: LayerId): number {
    return this._layers.findIndex((l) => l.id === id);
  }

  private requireIndex(id: LayerId): number {
    const index = this.indexOfLayer(id);
    if (index < 0) throw new Error(`couche ${id} introuvable`);
    return index;
  }

  /**
   * Insère `layer` à `index` (par défaut juste au-dessus de la couche active,
   * ou tout en haut) et la rend active.
   */
  addLayer(layer: Layer, index?: number): number {
    if (this.getLayer(layer.id)) throw new Error(`couche ${layer.id} déjà présente`);
    const active = this._activeLayerId === null ? -1 : this.indexOfLayer(this._activeLayerId);
    const at = index ?? (active >= 0 ? active + 1 : this._layers.length);
    if (!Number.isInteger(at) || at < 0 || at > this._layers.length) {
      throw new RangeError(`index de couche invalide : ${at}`);
    }
    this._layers.splice(at, 0, layer);
    this.events.emit('layers', { kind: 'added', layerId: layer.id, index: at });
    this.setActiveLayer(layer.id);
    this.emitPixels(layer, { x: 0, y: 0, width: layer.width, height: layer.height });
    return at;
  }

  /**
   * Retire la couche et la retourne avec sa position (pour pouvoir l'annuler).
   * La couche active devient celle du dessous, sinon celle du dessus.
   */
  removeLayer(id: LayerId): { layer: Layer; index: number } {
    const index = this.requireIndex(id);
    const [layer] = this._layers.splice(index, 1) as [Layer];
    this.events.emit('layers', { kind: 'removed', layerId: id, index });
    if (this._activeLayerId === id) {
      const next = this._layers[Math.max(0, index - 1)] ?? null;
      this.setActiveLayer(next?.id ?? null);
    }
    this.emitPixels(layer, { x: 0, y: 0, width: layer.width, height: layer.height });
    return { layer, index };
  }

  /** Déplace la couche à l'index `to` (0 = tout en bas). */
  moveLayer(id: LayerId, to: number): void {
    const from = this.requireIndex(id);
    if (!Number.isInteger(to) || to < 0 || to >= this._layers.length) {
      throw new RangeError(`index de couche invalide : ${to}`);
    }
    if (from === to) return;
    const [layer] = this._layers.splice(from, 1) as [Layer];
    this._layers.splice(to, 0, layer);
    this.events.emit('layers', { kind: 'moved', layerId: id, from, to });
    this.emitPixels(layer, { x: 0, y: 0, width: layer.width, height: layer.height });
  }

  setActiveLayer(id: LayerId | null): void {
    if (id !== null) this.requireIndex(id);
    if (id === this._activeLayerId) return;
    this._activeLayerId = id;
    this.events.emit('activeLayer', { layerId: id });
  }

  /**
   * Modifie les propriétés d'une couche et retourne les anciennes valeurs
   * des propriétés effectivement changées (pour l'historique).
   */
  setLayerProps(id: LayerId, props: Partial<LayerProps>): Partial<LayerProps> {
    const layer = this._layers[this.requireIndex(id)]!;
    const before = layer.bounds;
    const previous: Partial<LayerProps> = {};
    const changed: (keyof LayerProps)[] = [];
    const next = { ...props };
    if (next.opacity !== undefined) next.opacity = clampOpacity(next.opacity);

    for (const key of Object.keys(next) as (keyof LayerProps)[]) {
      const value = next[key];
      if (value === undefined || layer[key] === value) continue;
      (previous as Record<string, unknown>)[key] = layer[key];
      (layer as unknown as Record<string, unknown>)[key] = value;
      changed.push(key);
    }
    if (changed.length === 0) return previous;

    this.events.emit('layers', { kind: 'props', layerId: id, changed });
    // Le nom et le verrou d'alpha ne changent pas l'image.
    if (changed.some((k) => k !== 'name' && k !== 'lockAlpha')) {
      // Un déplacement salit l'ancienne et la nouvelle position.
      this.emitDocRect(id, before);
      if (changed.includes('offsetX') || changed.includes('offsetY')) {
        this.emitDocRect(id, layer.bounds);
      }
    }
    return previous;
  }

  // --- Pixels --------------------------------------------------------------

  /**
   * À appeler après avoir écrit dans `layer.data`. `rect` est en coordonnées
   * locales à la couche (toute la couche par défaut).
   */
  notifyPixelsChanged(id: LayerId, rect?: Rect): void {
    const layer = this._layers[this.requireIndex(id)]!;
    this.emitPixels(layer, rect ?? { x: 0, y: 0, width: layer.width, height: layer.height });
  }

  private emitPixels(layer: Layer, local: Rect): void {
    this.emitDocRect(layer.id, translateRect(local, layer.offsetX, layer.offsetY));
  }

  private emitDocRect(layerId: LayerId, docRect: Rect): void {
    const clipped = intersectRect(docRect, this.bounds);
    if (!isEmptyRect(clipped)) this.events.emit('pixels', { layerId, rect: clipped });
  }

  // --- Couleurs ------------------------------------------------------------

  get foreground(): Rgba {
    return this._foreground;
  }

  get background(): Rgba {
    return this._background;
  }

  setColors(colors: { foreground?: Rgba; background?: Rgba }): void {
    const fg = colors.foreground ?? this._foreground;
    const bg = colors.background ?? this._background;
    if (colorEquals(fg, this._foreground) && colorEquals(bg, this._background)) return;
    this._foreground = fg;
    this._background = bg;
    this.events.emit('colors', { foreground: fg, background: bg });
  }

  /** Inverse premier et arrière-plan (raccourci X de GIMP). */
  swapColors(): void {
    this.setColors({ foreground: this._background, background: this._foreground });
  }

  /** Noir / blanc (raccourci D de GIMP). */
  resetColors(): void {
    this.setColors({ foreground: BLACK, background: WHITE });
  }

  // --- Copie ---------------------------------------------------------------

  /** Copie profonde (pixels inclus, mêmes identifiants de couches, sans les abonnés). */
  clone(): ImageDocument {
    const copy = new ImageDocument(this.width, this.height, {
      foreground: this._foreground,
      background: this._background,
    });
    for (const layer of this._layers) copy._layers.push(layer.clone({ keepId: true }));
    copy._activeLayerId = this._activeLayerId;
    return copy;
  }
}
