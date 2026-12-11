import type { Rgba } from '../color';
import type { ImageDocument } from '../document/document';
import type { Layer } from '../document/layer';
import { intersectRect, isEmptyRect, type Rect } from '../rect';

/** Zone de sortie : buffer RGBA dont le pixel (0, 0) correspond au point document (`x`, `y`). */
interface Target {
  data: Uint8ClampedArray;
  x: number;
  y: number;
  stride: number;
}

/**
 * Compose les couches visibles du document dans `out`, uniquement sur `rect`
 * (coordonnées document, clippé au canevas).
 *
 * `out` est un buffer RGBA non prémultiplié de la taille du document
 * (typiquement `ImageData.data`). Les pixels hors de `rect` ne sont pas touchés.
 *
 * Pour l'instant toutes les couches sont fusionnées en mode « normal » (source-over) ;
 * les autres modes arrivent avec l'issue #13.
 */
export function compositeRect(doc: ImageDocument, rect: Rect, out: Uint8ClampedArray): void {
  if (out.length !== doc.width * doc.height * 4) {
    throw new RangeError(
      `buffer de sortie de ${out.length} octets, ${doc.width * doc.height * 4} attendus`,
    );
  }
  compositeInto(doc.layers, intersectRect(rect, doc.bounds), {
    data: out,
    x: 0,
    y: 0,
    stride: doc.width,
  });
}

/**
 * Compose `rect` (coordonnées document) dans un nouveau buffer de la taille de `rect`.
 * Les pixels hors du canevas restent transparents.
 */
export function compositeRegion(doc: ImageDocument, rect: Rect): Uint8ClampedArray {
  return compositeLayers(doc.layers, rect, doc.bounds);
}

/**
 * Compose `layers` (du bas vers le haut, en tenant compte de leur visibilité et de
 * leur opacité) sur `rect` dans un nouveau buffer de la taille de `rect`.
 * `clip` limite la zone composée (le canevas pour un document) ; le reste est transparent.
 */
export function compositeLayers(
  layers: readonly Layer[],
  rect: Rect,
  clip: Rect = rect,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(Math.max(0, rect.width * rect.height * 4));
  compositeInto(layers, intersectRect(rect, clip), {
    data: out,
    x: rect.x,
    y: rect.y,
    stride: rect.width,
  });
  return out;
}

function compositeInto(layers: readonly Layer[], area: Rect, target: Target): void {
  if (isEmptyRect(area)) return;
  clearRect(target, area);
  let first = true;
  for (const layer of layers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    const region = intersectRect(area, layer.bounds);
    if (isEmptyRect(region)) continue;
    // Sur une zone encore vide, une couche à 100 % s'écrit telle quelle : copie de lignes.
    if (first && layer.opacity === 1 && isEqualRect(region, area)) {
      copyRows(layer, region, target);
    } else {
      blendNormal(layer, region, target);
    }
    first = false;
  }
}

/**
 * Pose `data` (RGBA non prémultiplié) sur une couleur opaque, sur place :
 * le résultat est entièrement opaque (aplatissement, export JPEG).
 */
export function fillBehind(data: Uint8ClampedArray, color: Rgba): void {
  const { r, g, b } = color;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]!;
    if (a === 255) continue;
    const t = a / 255;
    data[i] = data[i]! * t + r * (1 - t);
    data[i + 1] = data[i + 1]! * t + g * (1 - t);
    data[i + 2] = data[i + 2]! * t + b * (1 - t);
    data[i + 3] = 255;
  }
}

/** Compose tout le document dans un nouveau buffer. */
export function compositeAll(doc: ImageDocument): Uint8ClampedArray {
  return compositeRegion(doc, doc.bounds);
}

function isEqualRect(a: Rect, b: Rect): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/** Index dans `target.data` du point document (x, y). */
const targetIndex = (t: Target, x: number, y: number): number =>
  ((y - t.y) * t.stride + (x - t.x)) * 4;

function copyRows(layer: Layer, region: Rect, target: Target): void {
  const rowLen = region.width * 4;
  for (let y = region.y; y < region.y + region.height; y++) {
    const si = ((y - layer.offsetY) * layer.width + (region.x - layer.offsetX)) * 4;
    target.data.set(layer.data.subarray(si, si + rowLen), targetIndex(target, region.x, y));
  }
}

function clearRect(target: Target, r: Rect): void {
  for (let y = r.y; y < r.y + r.height; y++) {
    const start = targetIndex(target, r.x, y);
    target.data.fill(0, start, start + r.width * 4);
  }
}

/** Source-over en alpha non prémultiplié, avec l'opacité de la couche. */
function blendNormal(layer: Layer, region: Rect, target: Target): void {
  const out = target.data;
  const src = layer.data;
  const opacity = layer.opacity / 255;
  const rowLen = region.width * 4;

  for (let y = region.y; y < region.y + region.height; y++) {
    let si = ((y - layer.offsetY) * layer.width + (region.x - layer.offsetX)) * 4;
    let di = targetIndex(target, region.x, y);
    const end = di + rowLen;

    for (; di < end; di += 4, si += 4) {
      const srcA = src[si + 3]!;
      if (srcA === 0) continue;
      // Alpha source normalisé sur [0, 1], opacité de la couche comprise.
      const as = srcA * opacity;
      if (as >= 1) {
        out[di] = src[si]!;
        out[di + 1] = src[si + 1]!;
        out[di + 2] = src[si + 2]!;
        out[di + 3] = 255;
        continue;
      }
      const dstA = out[di + 3]!;
      const inv = 1 - as;
      if (dstA === 255) {
        // Fond opaque (cas le plus courant) : pas de division.
        out[di] = src[si]! * as + out[di]! * inv;
        out[di + 1] = src[si + 1]! * as + out[di + 1]! * inv;
        out[di + 2] = src[si + 2]! * as + out[di + 2]! * inv;
        continue;
      }
      const keep = (dstA / 255) * inv;
      const ao = as + keep;
      const k = 1 / ao;
      out[di] = (src[si]! * as + out[di]! * keep) * k;
      out[di + 1] = (src[si + 1]! * as + out[di + 1]! * keep) * k;
      out[di + 2] = (src[si + 2]! * as + out[di + 2]! * keep) * k;
      out[di + 3] = ao * 255;
    }
  }
}
