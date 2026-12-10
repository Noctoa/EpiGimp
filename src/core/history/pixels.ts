import type { ImageDocument } from '../document/document';
import type { Layer, LayerId } from '../document/layer';
import { intersectRect, isEmptyRect, unionRect, type Rect } from '../rect';
import type { Command } from './command';

/** Côté des tuiles sauvegardées par l'historique (coordonnées locales à la couche). */
export const TILE_SIZE = 64;

interface Tile {
  readonly rect: Rect;
  readonly before: Uint8ClampedArray;
  after?: Uint8ClampedArray;
}

function readRegion(layer: Layer, r: Rect): Uint8ClampedArray {
  const out = new Uint8ClampedArray(r.width * r.height * 4);
  const rowLen = r.width * 4;
  for (let y = 0; y < r.height; y++) {
    const start = layer.indexOf(r.x, r.y + y);
    out.set(layer.data.subarray(start, start + rowLen), y * rowLen);
  }
  return out;
}

function writeRegion(layer: Layer, r: Rect, pixels: Uint8ClampedArray): void {
  const rowLen = r.width * 4;
  for (let y = 0; y < r.height; y++) {
    layer.data.set(pixels.subarray(y * rowLen, (y + 1) * rowLen), layer.indexOf(r.x, r.y + y));
  }
}

function sameBytes(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function requireLayer(doc: ImageDocument, id: LayerId): Layer {
  const layer = doc.getLayer(id);
  if (!layer) throw new Error(`couche ${id} introuvable`);
  return layer;
}

/**
 * Enregistre une modification de pixels sur une couche (un trait, un remplissage, un filtre).
 *
 * Avant d'écrire dans une zone, appeler `touch(rect)` : les tuiles de 64 × 64 concernées
 * sont copiées la première fois qu'elles sont touchées (copy-on-first-write).
 * `commit()` produit une `TilePatchCommand` déjà appliquée, à passer à `History.push`.
 */
export class PixelTransaction {
  private readonly tiles = new Map<number, Tile>();
  private readonly layer: Layer;
  private readonly tilesPerRow: number;
  private done = false;

  constructor(
    private readonly doc: ImageDocument,
    readonly layerId: LayerId,
  ) {
    this.layer = requireLayer(doc, layerId);
    this.tilesPerRow = Math.ceil(this.layer.width / TILE_SIZE);
  }

  /** Signale qu'on va écrire dans `rect` (coordonnées locales à la couche). */
  touch(rect: Rect): void {
    if (this.done) throw new Error('transaction déjà terminée');
    const r = intersectRect(rect, {
      x: 0,
      y: 0,
      width: this.layer.width,
      height: this.layer.height,
    });
    if (isEmptyRect(r)) return;
    const tx0 = Math.floor(r.x / TILE_SIZE);
    const ty0 = Math.floor(r.y / TILE_SIZE);
    const tx1 = Math.floor((r.x + r.width - 1) / TILE_SIZE);
    const ty1 = Math.floor((r.y + r.height - 1) / TILE_SIZE);
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const key = ty * this.tilesPerRow + tx;
        if (this.tiles.has(key)) continue;
        const tileRect = intersectRect(
          { x: tx * TILE_SIZE, y: ty * TILE_SIZE, width: TILE_SIZE, height: TILE_SIZE },
          { x: 0, y: 0, width: this.layer.width, height: this.layer.height },
        );
        this.tiles.set(key, { rect: tileRect, before: readRegion(this.layer, tileRect) });
      }
    }
  }

  /**
   * Pixels d'origine (avant la transaction) de la tuile contenant le pixel local (x, y),
   * ou `undefined` si cette tuile n'a pas encore été touchée.
   */
  originalTileAt(x: number, y: number): { rect: Rect; data: Uint8ClampedArray } | undefined {
    const tile = this.tiles.get(
      Math.floor(y / TILE_SIZE) * this.tilesPerRow + Math.floor(x / TILE_SIZE),
    );
    return tile && { rect: tile.rect, data: tile.before };
  }

  /** Nombre de tuiles sauvegardées jusqu'ici. */
  get tileCount(): number {
    return this.tiles.size;
  }

  /**
   * Termine la transaction. Retourne `null` si aucun pixel n'a réellement changé
   * (rien à empiler).
   */
  commit(label: string): TilePatchCommand | null {
    this.finish();
    const changed: Required<Tile>[] = [];
    for (const tile of this.tiles.values()) {
      const after = readRegion(this.layer, tile.rect);
      if (!sameBytes(tile.before, after)) changed.push({ ...tile, after });
    }
    return changed.length ? new TilePatchCommand(label, this.layerId, changed) : null;
  }

  /** Annule les écritures faites depuis le début (ex. Échap pendant un trait). */
  abort(): void {
    this.finish();
    let dirty: Rect = { x: 0, y: 0, width: 0, height: 0 };
    for (const tile of this.tiles.values()) {
      writeRegion(this.layer, tile.rect, tile.before);
      dirty = unionRect(dirty, tile.rect);
    }
    if (!isEmptyRect(dirty)) this.doc.notifyPixelsChanged(this.layerId, dirty);
  }

  private finish(): void {
    if (this.done) throw new Error('transaction déjà terminée');
    this.done = true;
  }
}

/** Remplace des tuiles d'une couche par leur version « avant » ou « après ». */
export class TilePatchCommand implements Command {
  readonly byteSize: number;
  private readonly bounds: Rect;

  constructor(
    readonly label: string,
    readonly layerId: LayerId,
    private readonly tiles: readonly Required<Tile>[],
  ) {
    this.byteSize = tiles.reduce((sum, t) => sum + t.before.byteLength + t.after.byteLength, 0);
    this.bounds = tiles.reduce<Rect>((acc, t) => unionRect(acc, t.rect), {
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    });
  }

  get tileCount(): number {
    return this.tiles.length;
  }

  apply(doc: ImageDocument): void {
    this.write(doc, 'after');
  }

  revert(doc: ImageDocument): void {
    this.write(doc, 'before');
  }

  private write(doc: ImageDocument, which: 'before' | 'after'): void {
    const layer = requireLayer(doc, this.layerId);
    for (const tile of this.tiles) writeRegion(layer, tile.rect, tile[which]);
    doc.notifyPixelsChanged(this.layerId, this.bounds);
  }
}
