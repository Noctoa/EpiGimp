import { unzlibSync, zlibSync } from 'fflate';
import { assertValidSize } from '../document/layer';
import { crc32 } from './crc32';

/** Image RGBA 8 bits non prémultipliée, comme `Layer.data`. */
export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export const PNG_SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

export class PngError extends Error {
  override name = 'PngError';
}

// --- Encodage ----------------------------------------------------------------

export interface PngEncodeOptions {
  /** Niveau de compression zlib, 0 à 9 (6 par défaut). */
  level?: number;
}

/**
 * Encode une image RGBA en PNG, **sans perte** (contrairement au canvas, qui
 * prémultiplie l'alpha et abîme les pixels peu opaques).
 * Une image entièrement opaque est écrite en RGB (25 % de données en moins).
 */
export function encodePng(image: RgbaImage, options: PngEncodeOptions = {}): Uint8Array {
  const { width, height, data } = image;
  assertValidSize(width, height);
  if (data.length !== width * height * 4) {
    throw new RangeError(`buffer de ${data.length} octets, ${width * height * 4} attendus`);
  }
  const opaque = isOpaque(data);
  const bpp = opaque ? 3 : 4;
  const stride = width * bpp;

  // Lignes brutes (avec un octet de filtre en tête), filtrées ligne par ligne.
  const raw = new Uint8Array((stride + 1) * height);
  let prev = new Uint8Array(stride);
  let cur = new Uint8Array(stride);
  const candidates = Array.from({ length: 5 }, () => new Uint8Array(stride));
  for (let y = 0; y < height; y++) {
    if (opaque) {
      for (let x = 0, s = y * width * 4, d = 0; x < width; x++, s += 4, d += 3) {
        cur[d] = data[s]!;
        cur[d + 1] = data[s + 1]!;
        cur[d + 2] = data[s + 2]!;
      }
    } else {
      cur.set(data.subarray(y * stride, (y + 1) * stride));
    }
    const filter = filterRow(cur, prev, bpp, candidates);
    const out = (stride + 1) * y;
    raw[out] = filter;
    raw.set(candidates[filter]!, out + 1);
    [prev, cur] = [cur, prev];
  }

  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr[8] = 8; // profondeur
  ihdr[9] = opaque ? 2 : 6; // RGB ou RGBA
  // compression, filtre, entrelacement : 0

  const level = Math.min(9, Math.max(0, Math.round(options.level ?? 6))) as PngLevel;
  return concat([
    PNG_SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlibSync(raw, { level })),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

type PngLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

function isOpaque(data: Uint8ClampedArray): boolean {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false;
  return true;
}

/**
 * Calcule les 5 filtres PNG de la ligne dans `out` et retourne le meilleur
 * (somme minimale des valeurs absolues, l'heuristique recommandée par la norme).
 */
function filterRow(cur: Uint8Array, prev: Uint8Array, bpp: number, out: Uint8Array[]): number {
  const [none, sub, up, avg, paeth] = out as [
    Uint8Array,
    Uint8Array,
    Uint8Array,
    Uint8Array,
    Uint8Array,
  ];
  none.set(cur);
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  let s3 = 0;
  let s4 = 0;
  for (let i = 0; i < cur.length; i++) {
    const x = cur[i]!;
    const a = i >= bpp ? cur[i - bpp]! : 0;
    const b = prev[i]!;
    const c = i >= bpp ? prev[i - bpp]! : 0;
    // Valeurs stockées modulo 256 par le Uint8Array ; on relit l'octet obtenu.
    sub[i] = x - a;
    up[i] = x - b;
    avg[i] = x - ((a + b) >> 1);
    paeth[i] = x - paethPredictor(a, b, c);
    s0 += x < 128 ? x : 256 - x;
    s1 += absByte(sub[i]!);
    s2 += absByte(up[i]!);
    s3 += absByte(avg[i]!);
    s4 += absByte(paeth[i]!);
  }
  const sums = [s0, s1, s2, s3, s4];
  let best = 0;
  for (let f = 1; f < 5; f++) if (sums[f]! < sums[best]!) best = f;
  return best;
}

/** Octet vu comme un entier signé, en valeur absolue. */
const absByte = (v: number): number => (v < 128 ? v : 256 - v);

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(body.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

// --- Décodage ----------------------------------------------------------------

export function isPng(bytes: Uint8Array): boolean {
  return bytes.length >= 8 && PNG_SIGNATURE.every((b, i) => bytes[i] === b);
}

interface Header {
  width: number;
  height: number;
  depth: number;
  colorType: number;
  interlace: number;
}

/** Canaux par pixel selon le type de couleur PNG. */
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const VALID_DEPTHS: Record<number, number[]> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16],
};

/** Passes Adam7 : [x0, y0, dx, dy]. */
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;

/**
 * Décode un PNG en RGBA 8 bits, sans perte : tous les types de couleur
 * (gris, RVB, palette, avec ou sans alpha), profondeurs 1 à 16 bits, transparence
 * `tRNS` et entrelacement Adam7. Les valeurs 16 bits sont arrondies sur 8 bits.
 * Les profils de couleur et le gamma sont ignorés.
 */
export function decodePng(bytes: Uint8Array): RgbaImage {
  if (!isPng(bytes)) throw new PngError("ce n'est pas un fichier PNG");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let header: Header | null = null;
  let palette: Uint8Array | null = null;
  let trns: Uint8Array | null = null;
  const idat: Uint8Array[] = [];

  let pos = 8;
  for (;;) {
    if (pos + 12 > bytes.length) throw new PngError('fichier PNG tronqué');
    const length = view.getUint32(pos);
    const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
    if (pos + 12 + length > bytes.length) throw new PngError(`chunk ${type} tronqué`);
    const body = bytes.subarray(pos + 8, pos + 8 + length);
    if (crc32(bytes.subarray(pos + 4, pos + 8 + length)) !== view.getUint32(pos + 8 + length)) {
      throw new PngError(`chunk ${type} corrompu (CRC invalide)`);
    }
    pos += 12 + length;

    if (type === 'IHDR') {
      header = readHeader(body);
    } else if (type === 'PLTE') {
      palette = body;
    } else if (type === 'tRNS') {
      trns = body;
    } else if (type === 'IDAT') {
      idat.push(body);
    } else if (type === 'IEND') {
      break;
    } else if (!header) {
      throw new PngError('chunk IHDR manquant');
    } else if ((type.charCodeAt(0) & 0x20) === 0) {
      throw new PngError(`chunk critique non pris en charge : ${type}`);
    }
  }
  if (!header) throw new PngError('chunk IHDR manquant');
  if (idat.length === 0) throw new PngError('aucune donnée image (IDAT)');
  if (header.colorType === 3 && !palette) throw new PngError('palette (PLTE) manquante');

  let raw: Uint8Array;
  try {
    raw = unzlibSync(concat(idat));
  } catch {
    throw new PngError('données image corrompues');
  }

  const { width, height } = header;
  const out = new Uint8ClampedArray(width * height * 4);
  const writer = pixelWriter(header, palette, trns, out);
  const bitsPerPixel = CHANNELS[header.colorType]! * header.depth;
  const bpp = Math.max(1, bitsPerPixel >> 3);

  let offset = 0;
  const passes = header.interlace ? ADAM7 : ([[0, 0, 1, 1]] as const);
  for (const [x0, y0, dx, dy] of passes) {
    const pw = Math.ceil((width - x0) / dx);
    const ph = Math.ceil((height - y0) / dy);
    if (pw <= 0 || ph <= 0) continue;
    const stride = Math.ceil((pw * bitsPerPixel) / 8);
    let prev = new Uint8Array(stride);
    let cur = new Uint8Array(stride);
    for (let py = 0; py < ph; py++) {
      if (offset + 1 + stride > raw.length) throw new PngError('données image incomplètes');
      unfilterRow(raw[offset]!, raw.subarray(offset + 1, offset + 1 + stride), prev, cur, bpp);
      offset += 1 + stride;
      writer(cur, pw, y0 + py * dy, x0, dx);
      [prev, cur] = [cur, prev];
    }
  }
  return { width, height, data: out };
}

function readHeader(body: Uint8Array): Header {
  if (body.length !== 13) throw new PngError('chunk IHDR invalide');
  const v = new DataView(body.buffer, body.byteOffset, 13);
  const header: Header = {
    width: v.getUint32(0),
    height: v.getUint32(4),
    depth: body[8]!,
    colorType: body[9]!,
    interlace: body[12]!,
  };
  try {
    assertValidSize(header.width, header.height);
  } catch (e) {
    throw new PngError(`dimensions non prises en charge : ${(e as Error).message}`);
  }
  if (!VALID_DEPTHS[header.colorType]?.includes(header.depth)) {
    throw new PngError(
      `format non pris en charge (type ${header.colorType}, ${header.depth} bits)`,
    );
  }
  if (body[10] !== 0 || body[11] !== 0 || header.interlace > 1) {
    throw new PngError('méthode de compression, de filtre ou d’entrelacement inconnue');
  }
  return header;
}

function unfilterRow(
  filter: number,
  src: Uint8Array,
  prev: Uint8Array,
  out: Uint8Array,
  bpp: number,
): void {
  const n = src.length;
  switch (filter) {
    case 0:
      out.set(src);
      break;
    case 1:
      for (let i = 0; i < n; i++) out[i] = src[i]! + (i >= bpp ? out[i - bpp]! : 0);
      break;
    case 2:
      for (let i = 0; i < n; i++) out[i] = src[i]! + prev[i]!;
      break;
    case 3:
      for (let i = 0; i < n; i++) {
        out[i] = src[i]! + (((i >= bpp ? out[i - bpp]! : 0) + prev[i]!) >> 1);
      }
      break;
    case 4:
      for (let i = 0; i < n; i++) {
        const a = i >= bpp ? out[i - bpp]! : 0;
        const c = i >= bpp ? prev[i - bpp]! : 0;
        out[i] = src[i]! + paethPredictor(a, prev[i]!, c);
      }
      break;
    default:
      throw new PngError(`filtre de ligne inconnu : ${filter}`);
  }
}

/** 16 bits → 8 bits arrondi. */
const to8 = (v: number): number => Math.round(v / 257);

/**
 * Retourne une fonction qui convertit une ligne défiltrée (`pw` pixels) en RGBA
 * et l'écrit à la ligne `y`, colonnes `x0`, `x0 + dx`…
 */
function pixelWriter(
  { width, depth, colorType }: Header,
  palette: Uint8Array | null,
  trns: Uint8Array | null,
  out: Uint8ClampedArray,
): (row: Uint8Array, pw: number, y: number, x0: number, dx: number) => void {
  const channels = CHANNELS[colorType]!;
  /** Échantillon `k` (0-based) de la ligne, sur `depth` bits, non normalisé. */
  const sample = (row: Uint8Array, k: number): number => {
    switch (depth) {
      case 16:
        return (row[k * 2]! << 8) | row[k * 2 + 1]!;
      case 8:
        return row[k]!;
      default: {
        const bit = k * depth;
        const shift = 8 - depth - (bit & 7);
        return (row[bit >> 3]! >> shift) & ((1 << depth) - 1);
      }
    }
  };
  // Mise à l'échelle 8 bits des niveaux de gris (1, 2, 4 bits → 0..255).
  const scale =
    depth === 16
      ? to8
      : depth === 8
        ? (v: number) => v
        : (v: number) => Math.round((v * 255) / ((1 << depth) - 1));
  const trnsValue = (i: number): number | null =>
    trns && trns.length >= (i + 1) * 2 ? (trns[i * 2]! << 8) | trns[i * 2 + 1]! : null;
  const grayKey = colorType === 0 ? trnsValue(0) : null;
  const rgbKey =
    colorType === 2 && trns && trns.length >= 6 ? [trnsValue(0), trnsValue(1), trnsValue(2)] : null;

  // Chemins rapides : RGBA et RGB 8 bits non entrelacés (ce qu'écrit `encodePng`).
  if (depth === 8 && colorType === 6) {
    return (row, pw, y, x0, dx) => {
      if (dx === 1) out.set(row.subarray(0, pw * 4), (y * width + x0) * 4);
      else
        for (let px = 0; px < pw; px++)
          out.set(row.subarray(px * 4, px * 4 + 4), (y * width + x0 + px * dx) * 4);
    };
  }
  if (depth === 8 && colorType === 2 && !rgbKey) {
    return (row, pw, y, x0, dx) => {
      for (let px = 0, s = 0; px < pw; px++, s += 3) {
        const o = (y * width + x0 + px * dx) * 4;
        out[o] = row[s]!;
        out[o + 1] = row[s + 1]!;
        out[o + 2] = row[s + 2]!;
        out[o + 3] = 255;
      }
    };
  }

  return (row, pw, y, x0, dx) => {
    for (let px = 0; px < pw; px++) {
      const o = (y * width + x0 + px * dx) * 4;
      const k = px * channels;
      switch (colorType) {
        case 0: {
          const v = sample(row, k);
          const g = scale(v);
          out[o] = out[o + 1] = out[o + 2] = g;
          out[o + 3] = v === grayKey ? 0 : 255;
          break;
        }
        case 2: {
          const r = sample(row, k);
          const g = sample(row, k + 1);
          const b = sample(row, k + 2);
          out[o] = scale(r);
          out[o + 1] = scale(g);
          out[o + 2] = scale(b);
          out[o + 3] = rgbKey && r === rgbKey[0] && g === rgbKey[1] && b === rgbKey[2] ? 0 : 255;
          break;
        }
        case 3: {
          const i = sample(row, k);
          if (i * 3 + 2 >= palette!.length) throw new PngError(`index de palette invalide : ${i}`);
          out[o] = palette![i * 3]!;
          out[o + 1] = palette![i * 3 + 1]!;
          out[o + 2] = palette![i * 3 + 2]!;
          out[o + 3] = trns && i < trns.length ? trns[i]! : 255;
          break;
        }
        case 4: {
          const g = scale(sample(row, k));
          out[o] = out[o + 1] = out[o + 2] = g;
          out[o + 3] = scale(sample(row, k + 1));
          break;
        }
        default: {
          out[o] = scale(sample(row, k));
          out[o + 1] = scale(sample(row, k + 1));
          out[o + 2] = scale(sample(row, k + 2));
          out[o + 3] = scale(sample(row, k + 3));
        }
      }
    }
  };
}
