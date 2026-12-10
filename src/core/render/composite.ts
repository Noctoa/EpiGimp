import type { ImageDocument } from '../document/document';
import type { Layer } from '../document/layer';
import { intersectRect, isEmptyRect, type Rect } from '../rect';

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
  const area = intersectRect(rect, doc.bounds);
  if (isEmptyRect(area)) return;

  clearRect(out, doc.width, area);
  let first = true;
  for (const layer of doc.layers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    const region = intersectRect(area, layer.bounds);
    if (isEmptyRect(region)) continue;
    // Sur une zone encore vide, une couche à 100 % s'écrit telle quelle : copie de lignes.
    if (first && layer.opacity === 1 && isEqualRect(region, area)) {
      copyRows(layer, region, out, doc.width);
    } else {
      blendNormal(layer, region, out, doc.width);
    }
    first = false;
  }
}

function isEqualRect(a: Rect, b: Rect): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

function copyRows(layer: Layer, region: Rect, out: Uint8ClampedArray, stride: number): void {
  const rowLen = region.width * 4;
  for (let y = region.y; y < region.y + region.height; y++) {
    const si = ((y - layer.offsetY) * layer.width + (region.x - layer.offsetX)) * 4;
    out.set(layer.data.subarray(si, si + rowLen), (y * stride + region.x) * 4);
  }
}

/** Compose tout le document dans un nouveau buffer. */
export function compositeAll(doc: ImageDocument): Uint8ClampedArray {
  const out = new Uint8ClampedArray(doc.width * doc.height * 4);
  compositeRect(doc, doc.bounds, out);
  return out;
}

function clearRect(out: Uint8ClampedArray, stride: number, r: Rect): void {
  for (let y = r.y; y < r.y + r.height; y++) {
    const start = (y * stride + r.x) * 4;
    out.fill(0, start, start + r.width * 4);
  }
}

/** Source-over en alpha non prémultiplié, avec l'opacité de la couche. */
function blendNormal(layer: Layer, region: Rect, out: Uint8ClampedArray, stride: number): void {
  const src = layer.data;
  const opacity = layer.opacity / 255;
  const rowLen = region.width * 4;

  for (let y = region.y; y < region.y + region.height; y++) {
    let si = ((y - layer.offsetY) * layer.width + (region.x - layer.offsetX)) * 4;
    let di = (y * stride + region.x) * 4;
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
