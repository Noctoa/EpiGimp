import type { Layer } from '../document/layer';
import type { RgbaImage } from '../io/png';

/** Points échantillonnés par côté de chaque pixel de la vignette. */
const SAMPLES = 4;

/**
 * Vignette de la couche tenant dans `maxWidth × maxHeight` (proportions gardées).
 * Chaque pixel moyenne une grille de 4 × 4 points de la couche, pondérée par l'alpha :
 * rapide même sur une couche de 50 Mpx, et sans le crénelage d'un seul échantillon.
 */
export function layerThumbnail(layer: Layer, maxWidth: number, maxHeight: number): RgbaImage {
  const scale = Math.min(maxWidth / layer.width, maxHeight / layer.height, 1);
  const width = Math.max(1, Math.round(layer.width * scale));
  const height = Math.max(1, Math.round(layer.height * scale));
  const data = new Uint8ClampedArray(width * height * 4);
  const src = layer.data;
  const sx = layer.width / width;
  const sy = layer.height / height;
  const n = Math.min(SAMPLES, Math.ceil(sx));
  const m = Math.min(SAMPLES, Math.ceil(sy));

  for (let ty = 0; ty < height; ty++) {
    for (let tx = 0; tx < width; tx++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let j = 0; j < m; j++) {
        const y = Math.min(layer.height - 1, Math.floor((ty + (j + 0.5) / m) * sy));
        for (let i = 0; i < n; i++) {
          const x = Math.min(layer.width - 1, Math.floor((tx + (i + 0.5) / n) * sx));
          const k = (y * layer.width + x) * 4;
          const w = src[k + 3]!;
          r += src[k]! * w;
          g += src[k + 1]! * w;
          b += src[k + 2]! * w;
          a += w;
        }
      }
      const o = (ty * width + tx) * 4;
      if (a > 0) {
        data[o] = r / a;
        data[o + 1] = g / a;
        data[o + 2] = b / a;
        data[o + 3] = a / (n * m);
      }
    }
  }
  return { width, height, data };
}
