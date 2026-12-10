import type { Rgba } from '../color';
import type { ImageDocument } from '../document/document';
import type { Layer } from '../document/layer';
import type { History } from '../history/history';
import { PixelTransaction } from '../history/pixels';
import { intersectRect, isEmptyRect, unionRect, type Rect } from '../rect';

export type StrokeMode = 'paint' | 'erase';

export interface DabShape {
  /** Rayon en pixels (taille / 2). */
  radius: number;
  /** 0 = bord très doux, 1 = bord net (anti-aliasé). Ignoré si `aliased`. */
  hardness: number;
  /** Bord dur sans anti-aliasing (crayon). */
  aliased: boolean;
}

export interface StrokeOptions {
  mode: StrokeMode;
  color: Rgba;
  /** Opacité du trait entier, 0..1. */
  opacity: number;
  label: string;
}

const EMPTY: Rect = { x: 0, y: 0, width: 0, height: 0 };

/** Couverture (0..1) d'un pixel dont le centre est à distance `d` du centre du tampon. */
export function dabCoverage(d: number, shape: DabShape): number {
  const r = Math.max(0.5, shape.radius);
  if (shape.aliased) return d <= r ? 1 : 0;
  const edge = Math.min(1, Math.max(0, r - d + 0.5)); // anti-aliasing du bord
  if (edge === 0) return 0;
  const inner = r * Math.min(1, Math.max(0, shape.hardness));
  if (d <= inner) return edge;
  const t = Math.min(1, (d - inner) / (r - inner));
  return Math.min(edge, 1 - t * t * (3 - 2 * t)); // smoothstep décroissant
}

/**
 * Un trait sur une couche. Chaque pixel retient la **couverture maximale** reçue
 * pendant le trait, et sa couleur est recalculée depuis les pixels d'origine :
 * les tampons qui se chevauchent ne s'accumulent pas (pas de « perles »,
 * l'opacité du trait est respectée). Le trait entier forme une seule étape d'historique.
 */
export class Stroke {
  private readonly layer: Layer;
  private readonly tx: PixelTransaction;
  private readonly coverage: Uint8Array;
  private pending: Rect = EMPTY;
  private finished = false;

  constructor(
    private readonly doc: ImageDocument,
    layer: Layer,
    private readonly options: StrokeOptions,
  ) {
    this.layer = layer;
    this.tx = new PixelTransaction(doc, layer.id);
    this.coverage = new Uint8Array(layer.width * layer.height);
  }

  /** Pose un tampon centré en (x, y), en coordonnées **document**. */
  dab(x: number, y: number, shape: DabShape): void {
    if (this.finished) throw new Error('trait terminé');
    const layer = this.layer;
    let cx = x - layer.offsetX;
    let cy = y - layer.offsetY;
    const r = Math.max(0.5, shape.radius);
    if (shape.aliased) {
      // Crayon : centre calé sur la grille pour des formes régulières
      // (centre d'un pixel pour une taille impaire, coin pour une taille paire).
      const odd = Math.round(r * 2) % 2 === 1;
      cx = odd ? Math.floor(cx) + 0.5 : Math.round(cx);
      cy = odd ? Math.floor(cy) + 0.5 : Math.round(cy);
    }

    const bounds = intersectRect(
      {
        x: Math.floor(cx - r - 1),
        y: Math.floor(cy - r - 1),
        width: Math.ceil(2 * r + 3),
        height: Math.ceil(2 * r + 3),
      },
      { x: 0, y: 0, width: layer.width, height: layer.height },
    );
    if (isEmptyRect(bounds)) return;
    this.tx.touch(bounds);

    const { mode, color, opacity } = this.options;
    const data = layer.data;
    const cov = this.coverage;
    const width = layer.width;
    const colorA = (color.a / 255) * opacity;
    let tile: { rect: Rect; data: Uint8ClampedArray } | undefined;

    for (let py = bounds.y; py < bounds.y + bounds.height; py++) {
      const dy = py + 0.5 - cy;
      for (let px = bounds.x; px < bounds.x + bounds.width; px++) {
        const dx = px + 0.5 - cx;
        const k = Math.round(dabCoverage(Math.sqrt(dx * dx + dy * dy), shape) * 255);
        const ci = py * width + px;
        if (k <= cov[ci]!) continue;
        cov[ci] = k;

        if (
          !tile ||
          px < tile.rect.x ||
          py < tile.rect.y ||
          px >= tile.rect.x + tile.rect.width ||
          py >= tile.rect.y + tile.rect.height
        ) {
          tile = this.tx.originalTileAt(px, py)!;
        }
        const oi = ((py - tile.rect.y) * tile.rect.width + (px - tile.rect.x)) * 4;
        const o = tile.data;
        const di = ci * 4;
        const oa = o[oi + 3]! / 255;

        if (mode === 'erase') {
          data[di] = o[oi]!;
          data[di + 1] = o[oi + 1]!;
          data[di + 2] = o[oi + 2]!;
          data[di + 3] = oa * (1 - (k / 255) * opacity) * 255;
        } else {
          const s = (k / 255) * colorA;
          const keep = oa * (1 - s);
          const outA = s + keep;
          if (outA <= 0) {
            data[di] = data[di + 1] = data[di + 2] = data[di + 3] = 0;
            continue;
          }
          data[di] = (color.r * s + o[oi]! * keep) / outA;
          data[di + 1] = (color.g * s + o[oi + 1]! * keep) / outA;
          data[di + 2] = (color.b * s + o[oi + 2]! * keep) / outA;
          data[di + 3] = outA * 255;
        }
      }
    }
    this.pending = unionRect(this.pending, bounds);
  }

  /** Signale au renderer les pixels modifiés depuis le dernier appel. */
  flush(): void {
    if (isEmptyRect(this.pending)) return;
    this.doc.notifyPixelsChanged(this.layer.id, this.pending);
    this.pending = EMPTY;
  }

  /** Termine le trait et l'ajoute à l'historique (s'il a changé quelque chose). */
  commit(history: History): void {
    this.flush();
    this.finished = true;
    const cmd = this.tx.commit(this.options.label);
    if (cmd) history.push(cmd);
  }

  /** Abandonne le trait : l'image revient à son état d'avant. */
  cancel(): void {
    this.pending = EMPTY;
    this.finished = true;
    this.tx.abort();
  }
}
