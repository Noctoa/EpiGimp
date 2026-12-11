import { zlibSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { crc32 } from './crc32';
import { PNG_SIGNATURE, PngError, decodePng, encodePng, isPng, type RgbaImage } from './png';

function randomImage(width: number, height: number, seed = 1, opaque = false): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  let s = seed;
  for (let i = 0; i < data.length; i++) {
    s = (s * 1103515245 + 12345) >>> 0;
    data[i] = opaque && i % 4 === 3 ? 255 : s >>> 24;
  }
  return { width, height, data };
}

// --- Fabrication de PNG de test (tous types de couleur, Adam7) -----------------

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(body.length + 12);
  const v = new DataView(out.buffer);
  v.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  v.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
];

interface PngSpec {
  width: number;
  height: number;
  colorType: number;
  depth: number;
  /** Échantillons par pixel, ligne par ligne (`samples[y][x]` = tableau de canaux). */
  samples: number[][][];
  interlace?: boolean;
  extra?: Uint8Array[];
}

/** Construit un PNG brut (filtre 0) à partir d'échantillons. */
function buildPng({ width, height, colorType, depth, samples, interlace, extra = [] }: PngSpec) {
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr[8] = depth;
  ihdr[9] = colorType;
  ihdr[12] = interlace ? 1 : 0;

  const rows: number[] = [];
  const passes = interlace ? ADAM7 : [[0, 0, 1, 1]];
  for (const [x0, y0, dx, dy] of passes as [number, number, number, number][]) {
    for (let y = y0; y < height; y += dy) {
      const values: number[] = [];
      for (let x = x0; x < width; x += dx) values.push(...samples[y]![x]!);
      if (values.length === 0) continue;
      rows.push(0);
      if (depth === 16) {
        for (const s of values) rows.push(s >> 8, s & 0xff);
      } else if (depth === 8) {
        rows.push(...values);
      } else {
        let byte = 0;
        let bits = 0;
        for (const s of values) {
          byte = (byte << depth) | s;
          bits += depth;
          if (bits === 8) {
            rows.push(byte);
            byte = 0;
            bits = 0;
          }
        }
        if (bits > 0) rows.push(byte << (8 - bits));
      }
    }
  }
  return concat([
    PNG_SIGNATURE,
    chunk('IHDR', ihdr),
    ...extra,
    chunk('IDAT', zlibSync(Uint8Array.from(rows))),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

const grid = <T>(w: number, h: number, f: (x: number, y: number) => T): T[][] =>
  Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => f(x, y)));

const px = (img: RgbaImage, x: number, y: number) => {
  const i = (y * img.width + x) * 4;
  return [...img.data.subarray(i, i + 4)];
};

describe('encodePng / decodePng', () => {
  it('round-trips RGBA pixels exactly, including low alpha', () => {
    const img = randomImage(37, 23);
    const out = decodePng(encodePng(img));
    expect(out.width).toBe(37);
    expect(out.height).toBe(23);
    expect(out.data).toEqual(img.data);
  });

  it('round-trips at every compression level', () => {
    const img = randomImage(9, 7, 3);
    for (const level of [0, 1, 9])
      expect(decodePng(encodePng(img, { level })).data).toEqual(img.data);
  });

  it('writes opaque images as RGB and reads them back', () => {
    const img = randomImage(16, 5, 7, true);
    const png = encodePng(img);
    expect(png[25]).toBe(2); // type de couleur dans IHDR
    expect(decodePng(png).data).toEqual(img.data);
  });

  it('round-trips a 1 × 1 image', () => {
    const img = { width: 1, height: 1, data: Uint8ClampedArray.of(1, 2, 3, 4) };
    expect(decodePng(encodePng(img)).data).toEqual(img.data);
  });

  it('compresses uniform images', () => {
    const img = { width: 256, height: 256, data: new Uint8ClampedArray(256 * 256 * 4).fill(200) };
    expect(encodePng(img).length).toBeLessThan(2000);
  });

  it('rejects a buffer of the wrong size', () => {
    expect(() => encodePng({ width: 2, height: 2, data: new Uint8ClampedArray(3) })).toThrow(
      RangeError,
    );
  });
});

describe('decodePng formats', () => {
  it('reads 8-bit grayscale', () => {
    const png = buildPng({
      width: 2,
      height: 1,
      colorType: 0,
      depth: 8,
      samples: [[[0], [200]]],
    });
    const img = decodePng(png);
    expect(px(img, 1, 0)).toEqual([200, 200, 200, 255]);
  });

  it('scales 1, 2 and 4-bit grayscale to 0..255', () => {
    for (const depth of [1, 2, 4]) {
      const max = (1 << depth) - 1;
      const png = buildPng({
        width: 9, // ligne non alignée sur l'octet
        height: 2,
        colorType: 0,
        depth,
        samples: grid(9, 2, (x) => [x % 2 ? max : 0]),
      });
      const img = decodePng(png);
      expect(px(img, 0, 1)).toEqual([0, 0, 0, 255]);
      expect(px(img, 8, 0)).toEqual([0, 0, 0, 255]);
      expect(px(img, 7, 1)).toEqual([255, 255, 255, 255]);
    }
  });

  it('reads 16-bit RGB and RGBA, rounding to 8 bits', () => {
    const rgb = decodePng(
      buildPng({ width: 1, height: 1, colorType: 2, depth: 16, samples: [[[65535, 257 * 10, 0]]] }),
    );
    expect(px(rgb, 0, 0)).toEqual([255, 10, 0, 255]);
    const rgba = decodePng(
      buildPng({
        width: 1,
        height: 1,
        colorType: 6,
        depth: 16,
        samples: [[[0, 0, 65535, 32896]]],
      }),
    );
    expect(px(rgba, 0, 0)).toEqual([0, 0, 255, 128]);
  });

  it('reads gray + alpha', () => {
    const img = decodePng(
      buildPng({ width: 1, height: 1, colorType: 4, depth: 8, samples: [[[90, 30]]] }),
    );
    expect(px(img, 0, 0)).toEqual([90, 90, 90, 30]);
  });

  it('reads palettes with tRNS transparency', () => {
    const plte = chunk('PLTE', Uint8Array.of(255, 0, 0, 0, 255, 0, 0, 0, 255));
    const trns = chunk('tRNS', Uint8Array.of(0, 128)); // index 2 : opaque par défaut
    const img = decodePng(
      buildPng({
        width: 3,
        height: 1,
        colorType: 3,
        depth: 2,
        samples: [[[0], [1], [2]]],
        extra: [plte, trns],
      }),
    );
    expect(px(img, 0, 0)).toEqual([255, 0, 0, 0]);
    expect(px(img, 1, 0)).toEqual([0, 255, 0, 128]);
    expect(px(img, 2, 0)).toEqual([0, 0, 255, 255]);
  });

  it('applies tRNS color keys to gray and RGB images', () => {
    const gray = decodePng(
      buildPng({
        width: 2,
        height: 1,
        colorType: 0,
        depth: 8,
        samples: [[[7], [8]]],
        extra: [chunk('tRNS', Uint8Array.of(0, 7))],
      }),
    );
    expect(px(gray, 0, 0)[3]).toBe(0);
    expect(px(gray, 1, 0)[3]).toBe(255);
    const rgb = decodePng(
      buildPng({
        width: 2,
        height: 1,
        colorType: 2,
        depth: 8,
        samples: [
          [
            [1, 2, 3],
            [1, 2, 4],
          ],
        ],
        extra: [chunk('tRNS', Uint8Array.of(0, 1, 0, 2, 0, 3))],
      }),
    );
    expect(px(rgb, 0, 0)).toEqual([1, 2, 3, 0]);
    expect(px(rgb, 1, 0)).toEqual([1, 2, 4, 255]);
  });

  it('de-interlaces Adam7 images', () => {
    const w = 13;
    const h = 11;
    const samples = grid(w, h, (x, y) => [x * 10, y * 20, (x + y) % 256, 255 - x]);
    const img = decodePng(
      buildPng({ width: w, height: h, colorType: 6, depth: 8, samples, interlace: true }),
    );
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) expect(px(img, x, y)).toEqual(samples[y]![x]);

    const gray = decodePng(
      buildPng({
        width: w,
        height: h,
        colorType: 0,
        depth: 1,
        samples: grid(w, h, (x, y) => [(x + y) % 2]),
        interlace: true,
      }),
    );
    expect(px(gray, 3, 4)[0]).toBe(255);
    expect(px(gray, 3, 5)[0]).toBe(0);
  });

  it('ignores unknown ancillary chunks', () => {
    const png = buildPng({
      width: 1,
      height: 1,
      colorType: 0,
      depth: 8,
      samples: [[[5]]],
      extra: [chunk('tEXt', new TextEncoder().encode('Comment\0hello'))],
    });
    expect(px(decodePng(png), 0, 0)).toEqual([5, 5, 5, 255]);
  });
});

describe('decodePng errors', () => {
  const valid = () => encodePng(randomImage(4, 4));

  it('detects the PNG signature', () => {
    expect(isPng(valid())).toBe(true);
    expect(isPng(Uint8Array.of(1, 2, 3))).toBe(false);
    expect(() => decodePng(Uint8Array.of(1, 2, 3))).toThrow(PngError);
  });

  it('rejects truncated files', () => {
    const png = valid();
    expect(() => decodePng(png.subarray(0, png.length - 20))).toThrow(PngError);
  });

  it('rejects corrupted chunks (CRC)', () => {
    const png = valid().slice();
    png[40]! ^= 0xff; // dans IDAT
    expect(() => decodePng(png)).toThrow(/CRC/);
  });

  it('rejects unsupported formats and unknown critical chunks', () => {
    expect(() =>
      decodePng(buildPng({ width: 1, height: 1, colorType: 2, depth: 4, samples: [[[1, 1, 1]]] })),
    ).toThrow(/non pris en charge/);
    expect(() =>
      decodePng(
        buildPng({
          width: 1,
          height: 1,
          colorType: 0,
          depth: 8,
          samples: [[[1]]],
          extra: [chunk('ABCD', new Uint8Array(0))],
        }),
      ),
    ).toThrow(/ABCD/);
  });

  it('rejects palette images without PLTE', () => {
    expect(() =>
      decodePng(buildPng({ width: 1, height: 1, colorType: 3, depth: 8, samples: [[[0]]] })),
    ).toThrow(/palette/);
  });
});
