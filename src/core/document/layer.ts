import { TRANSPARENT, type Rgba } from '../color';
import { intersectRect, isEmptyRect, type Rect } from '../rect';
import type { BlendMode } from './blend-mode';

export type LayerId = number;

let nextLayerId: LayerId = 1;

/** Taille maximale d'un côté, pour éviter les allocations absurdes. */
export const MAX_DIMENSION = 32768;

export function assertValidSize(width: number, height: number): void {
  for (const [label, v] of [
    ['largeur', width],
    ['hauteur', height],
  ] as const) {
    if (!Number.isInteger(v) || v < 1 || v > MAX_DIMENSION) {
      throw new RangeError(`${label} invalide : ${v} (entier entre 1 et ${MAX_DIMENSION} attendu)`);
    }
  }
}

export interface LayerOptions {
  name?: string;
  offsetX?: number;
  offsetY?: number;
  /** Entre 0 et 1. */
  opacity?: number;
  visible?: boolean;
  blendMode?: BlendMode;
  /** Verrouille l'alpha : la peinture ne change que la couleur des pixels. */
  lockAlpha?: boolean;
  /** Couleur de remplissage initiale (transparent par défaut). */
  fill?: Rgba;
  /** Pixels existants (RGBA, `width * height * 4` octets), repris sans copie. */
  data?: Uint8ClampedArray;
}

/** Propriétés d'une couche modifiables sans toucher aux pixels. */
export interface LayerProps {
  name: string;
  offsetX: number;
  offsetY: number;
  opacity: number;
  visible: boolean;
  blendMode: BlendMode;
  /** Verrou de l'alpha : la peinture ne modifie pas la transparence. */
  lockAlpha: boolean;
}

export const clampOpacity = (v: number): number => Math.min(1, Math.max(0, v));

/**
 * Couche raster : un buffer RGBA (alpha non prémultiplié) de `width × height` pixels,
 * placé à (`offsetX`, `offsetY`) dans le document.
 *
 * Les accès pixels se font en coordonnées **locales** à la couche.
 * Les écritures directes ne notifient personne : appeler
 * `ImageDocument.notifyPixelsChanged` après une modification.
 */
export class Layer implements LayerProps {
  readonly id: LayerId;
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
  name: string;
  offsetX: number;
  offsetY: number;
  opacity: number;
  visible: boolean;
  blendMode: BlendMode;
  lockAlpha: boolean;

  constructor(width: number, height: number, options: LayerOptions = {}, id?: LayerId) {
    assertValidSize(width, height);
    this.id = id ?? nextLayerId++;
    // Un id imposé (rechargement, instantané) ne doit jamais être réattribué ensuite.
    if (this.id >= nextLayerId) nextLayerId = this.id + 1;
    this.width = width;
    this.height = height;
    this.name = options.name ?? `Calque ${this.id}`;
    this.offsetX = options.offsetX ?? 0;
    this.offsetY = options.offsetY ?? 0;
    this.opacity = clampOpacity(options.opacity ?? 1);
    this.visible = options.visible ?? true;
    this.blendMode = options.blendMode ?? 'normal';
    this.lockAlpha = options.lockAlpha ?? false;

    const size = width * height * 4;
    if (options.data) {
      if (options.data.length !== size) {
        throw new RangeError(`buffer de ${options.data.length} octets, ${size} attendus`);
      }
      this.data = options.data;
    } else {
      this.data = new Uint8ClampedArray(size);
      if (options.fill && options.fill.a !== 0) this.fill(options.fill);
    }
  }

  /** Rectangle occupé par la couche, en coordonnées du document. */
  get bounds(): Rect {
    return { x: this.offsetX, y: this.offsetY, width: this.width, height: this.height };
  }

  contains(x: number, y: number): boolean {
    return (
      Number.isInteger(x) &&
      Number.isInteger(y) &&
      x >= 0 &&
      y >= 0 &&
      x < this.width &&
      y < this.height
    );
  }

  /** Index du canal rouge du pixel (x, y) dans `data`. Ne vérifie pas les bornes. */
  indexOf(x: number, y: number): number {
    return (y * this.width + x) * 4;
  }

  /** Pixel local (x, y) ; transparent hors de la couche. */
  getPixel(x: number, y: number): Rgba {
    if (!this.contains(x, y)) return TRANSPARENT;
    const i = this.indexOf(x, y);
    const d = this.data;
    return { r: d[i]!, g: d[i + 1]!, b: d[i + 2]!, a: d[i + 3]! };
  }

  /** Écrit le pixel local (x, y). Retourne `false` (sans rien écrire) hors de la couche. */
  setPixel(x: number, y: number, color: Rgba): boolean {
    if (!this.contains(x, y)) return false;
    const i = this.indexOf(x, y);
    const d = this.data;
    d[i] = color.r;
    d[i + 1] = color.g;
    d[i + 2] = color.b;
    d[i + 3] = color.a;
    return true;
  }

  /**
   * Remplit `area` (coordonnées locales, toute la couche par défaut) avec `color`.
   * Retourne la zone réellement modifiée.
   */
  fill(color: Rgba, area: Rect = { x: 0, y: 0, width: this.width, height: this.height }): Rect {
    const r = intersectRect(area, { x: 0, y: 0, width: this.width, height: this.height });
    if (isEmptyRect(r)) return r;
    // Écrit un pixel puis duplique la ligne : bien plus rapide que pixel par pixel.
    const first = this.indexOf(r.x, r.y);
    const rowBytes = r.width * 4;
    const d = this.data;
    for (let i = first; i < first + rowBytes; i += 4) {
      d[i] = color.r;
      d[i + 1] = color.g;
      d[i + 2] = color.b;
      d[i + 3] = color.a;
    }
    const row = d.slice(first, first + rowBytes);
    for (let y = r.y + 1; y < r.y + r.height; y++) d.set(row, this.indexOf(r.x, y));
    return r;
  }

  props(): LayerProps {
    const { name, offsetX, offsetY, opacity, visible, blendMode, lockAlpha } = this;
    return { name, offsetX, offsetY, opacity, visible, blendMode, lockAlpha };
  }

  /**
   * Copie profonde (pixels inclus). Par défaut la copie reçoit un nouvel identifiant ;
   * `keepId` sert aux instantanés (historique, sauvegarde).
   */
  clone(options: { name?: string; keepId?: boolean } = {}): Layer {
    return new Layer(
      this.width,
      this.height,
      { ...this.props(), name: options.name ?? this.name, data: this.data.slice() },
      options.keepId ? this.id : undefined,
    );
  }
}
