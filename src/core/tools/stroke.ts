import type { Rgba } from '../color';
import type { ImageDocument } from '../document/document';
import type { Layer } from '../document/layer';
import type { History } from '../history/history';
import { PixelTransaction } from '../history/pixels';
import { isEmptyRect, unionRect, type Rect } from '../rect';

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
  /**
   * Couleur peinte. Gomme : utilisée seulement si l'alpha de la couche est
   * verrouillé (on peint alors cette couleur, l'arrière-plan, au lieu d'effacer).
   */
  color: Rgba;
  /** Opacité du trait entier, 0..1. */
  opacity: number;
  label: string;
}

const EMPTY: Rect = { x: 0, y: 0, width: 0, height: 0 };
/** Résolution de la table de couverture, et surface de tampon à partir de laquelle on l'utilise. */
const LUT_SIZE = 4096;
const LUT_MIN_AREA = 4096;

/**
 * Cale un centre de tampon sur la grille pour des formes régulières au crayon :
 * centre d'un pixel pour un diamètre impair, coin de pixel pour un diamètre pair.
 */
export function snapToPixelGrid(p: { x: number; y: number }, diameter: number) {
  const odd = Math.round(diameter) % 2 === 1;
  return {
    x: odd ? Math.floor(p.x) + 0.5 : Math.round(p.x),
    y: odd ? Math.floor(p.y) + 0.5 : Math.round(p.y),
  };
}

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
  private lut: { radius: number; hardness: number; table: Uint8Array } | null = null;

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
    if (shape.aliased) ({ x: cx, y: cy } = snapToPixelGrid({ x: cx, y: cy }, r * 2));

    // Au-delà de ce rayon, la couverture est nulle (bord anti-aliasé compris).
    const outer = shape.aliased ? r : r + 0.5;
    const outer2 = outer * outer;
    // Pixels dont le centre (p + 0.5) est dans le disque de rayon `outer`.
    const x0 = Math.max(0, Math.ceil(cx - outer - 0.5));
    const x1 = Math.min(layer.width - 1, Math.floor(cx + outer - 0.5));
    const y0 = Math.max(0, Math.ceil(cy - outer - 0.5));
    const y1 = Math.min(layer.height - 1, Math.floor(cy + outer - 0.5));
    if (x0 > x1 || y0 > y1) return;
    const bounds: Rect = { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
    this.tx.touch(bounds);

    const { mode, color, opacity } = this.options;
    // Alpha verrouillé : on ne change que la couleur, y compris pour la gomme.
    const lockAlpha = layer.lockAlpha;
    const erase = mode === 'erase' && !lockAlpha;
    const cr = color.r;
    const cg = color.g;
    const cb = color.b;
    const colorA = (color.a / 255) * opacity;
    const data = layer.data;
    const cov = this.coverage;
    const width = layer.width;
    const aliased = shape.aliased;
    const lut = aliased ? null : this.coverageTable(shape, outer2);
    const lutScale = lut ? (lut.length - 1) / outer2 : 0;

    for (let py = y0; py <= y1; py++) {
      const dy = py + 0.5 - cy;
      const dy2 = dy * dy;
      const rest = outer2 - dy2;
      if (rest < 0) continue;
      // Segment de la ligne à l'intérieur du cercle : pas de test sur les coins.
      const half = Math.sqrt(rest);
      let start = Math.max(x0, Math.ceil(cx - half - 0.5));
      const end = Math.min(x1, Math.floor(cx + half - 0.5));
      const rowBase = py * width;

      while (start <= end) {
        // Une recherche de tuile d'origine par segment, pas par pixel.
        const tile = this.tx.originalTileAt(start, py)!;
        const tr = tile.rect;
        const o = tile.data;
        const segEnd = Math.min(end, tr.x + tr.width - 1);
        let oi = ((py - tr.y) * tr.width + (start - tr.x)) * 4;

        for (let px = start; px <= segEnd; px++, oi += 4) {
          const ci = rowBase + px;
          const current = cov[ci]!;
          // Déjà couvert à 100 % par un tampon précédent : cas le plus fréquent.
          if (current === 255) continue;
          let k = 255;
          if (!aliased) {
            const dx = px + 0.5 - cx;
            const d2 = dx * dx + dy2;
            k = lut
              ? lut[(d2 * lutScale) | 0]!
              : Math.round(dabCoverage(Math.sqrt(d2), shape) * 255);
          }
          if (k <= current) continue;
          cov[ci] = k;

          const di = ci * 4;
          const oa = o[oi + 3]! / 255;
          if (lockAlpha) {
            const s = (k / 255) * (mode === 'erase' ? opacity : colorA);
            data[di] = o[oi]! + (cr - o[oi]!) * s;
            data[di + 1] = o[oi + 1]! + (cg - o[oi + 1]!) * s;
            data[di + 2] = o[oi + 2]! + (cb - o[oi + 2]!) * s;
            data[di + 3] = o[oi + 3]!;
          } else if (erase) {
            data[di] = o[oi]!;
            data[di + 1] = o[oi + 1]!;
            data[di + 2] = o[oi + 2]!;
            data[di + 3] = oa * (1 - (k / 255) * opacity) * 255;
          } else {
            const sa = (k / 255) * colorA;
            const keep = oa * (1 - sa);
            const outA = sa + keep;
            if (outA <= 0) {
              data[di] = data[di + 1] = data[di + 2] = data[di + 3] = 0;
              continue;
            }
            data[di] = (cr * sa + o[oi]! * keep) / outA;
            data[di + 1] = (cg * sa + o[oi + 1]! * keep) / outA;
            data[di + 2] = (cb * sa + o[oi + 2]! * keep) / outA;
            data[di + 3] = outA * 255;
          }
        }
        start = segEnd + 1;
      }
    }
    this.pending = unionRect(this.pending, bounds);
  }

  /**
   * Table de couverture indexée par d² (évite racine carrée et courbe par pixel).
   * Réservée aux gros tampons, où sa construction est vite amortie ; réutilisée tant
   * que la forme ne change pas (souris : toujours la même).
   */
  private coverageTable(shape: DabShape, outer2: number): Uint8Array | null {
    if (Math.PI * outer2 < LUT_MIN_AREA) return null;
    const cached = this.lut;
    if (cached && cached.radius === shape.radius && cached.hardness === shape.hardness) {
      return cached.table;
    }
    const table = new Uint8Array(LUT_SIZE + 1);
    for (let i = 0; i <= LUT_SIZE; i++) {
      table[i] = Math.round(dabCoverage(Math.sqrt((i / LUT_SIZE) * outer2), shape) * 255);
    }
    this.lut = { radius: shape.radius, hardness: shape.hardness, table };
    return table;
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
