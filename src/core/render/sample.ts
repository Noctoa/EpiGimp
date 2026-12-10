import type { Rgba } from '../color';
import type { ImageDocument } from '../document/document';
import type { Layer } from '../document/layer';
import { intersectRect, isEmptyRect, type Rect } from '../rect';
import { compositeRegion } from './composite';

export interface SampleOptions {
  /** Échantillonner l'image composée (toutes les couches visibles) plutôt que la couche active. */
  merged?: boolean;
  /** Rayon de la moyenne : carré de (2r + 1)² pixels. 0 = un seul pixel. */
  radius?: number;
  /** Couche à échantillonner si `merged` est faux (couche active par défaut). */
  layer?: Layer | null;
}

/**
 * Couleur au point document (x, y), moyennée sur un carré de rayon `radius`.
 *
 * La moyenne est pondérée par l'alpha : des pixels transparents n'assombrissent pas
 * la couleur obtenue, ils ne font que baisser son alpha. Un seul pixel est relu exactement.
 * Retourne `null` hors du canevas ou sans couche à lire.
 */
export function sampleColor(
  doc: ImageDocument,
  x: number,
  y: number,
  options: SampleOptions = {},
): Rgba | null {
  const px = Math.floor(x);
  const py = Math.floor(y);
  if (px < 0 || py < 0 || px >= doc.width || py >= doc.height) return null;
  const r = Math.max(0, Math.floor(options.radius ?? 0));
  const area = intersectRect(
    { x: px - r, y: py - r, width: 2 * r + 1, height: 2 * r + 1 },
    doc.bounds,
  );

  if (options.merged) return average(compositeRegion(doc, area), area.width * area.height);

  const layer = options.layer === undefined ? doc.activeLayer : options.layer;
  if (!layer) return null;
  // Zone dans la couche ; les pixels hors couche comptent comme transparents.
  const inLayer = intersectRect(area, layer.bounds);
  const count = area.width * area.height;
  if (isEmptyRect(inLayer)) return { r: 0, g: 0, b: 0, a: 0 };
  return average(readLayer(layer, inLayer), count);
}

function readLayer(layer: Layer, docRect: Rect): Uint8ClampedArray {
  const out = new Uint8ClampedArray(docRect.width * docRect.height * 4);
  const rowLen = docRect.width * 4;
  for (let y = 0; y < docRect.height; y++) {
    const start = layer.indexOf(docRect.x - layer.offsetX, docRect.y + y - layer.offsetY);
    out.set(layer.data.subarray(start, start + rowLen), y * rowLen);
  }
  return out;
}

/** Moyenne pondérée par l'alpha sur `count` pixels (les absents de `data` sont transparents). */
function average(data: Uint8ClampedArray, count: number): Rgba {
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let sa = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]!;
    sr += data[i]! * a;
    sg += data[i + 1]! * a;
    sb += data[i + 2]! * a;
    sa += a;
  }
  if (sa === 0) return { r: 0, g: 0, b: 0, a: 0 };
  return {
    r: Math.round(sr / sa),
    g: Math.round(sg / sa),
    b: Math.round(sb / sa),
    a: Math.round(sa / count),
  };
}
