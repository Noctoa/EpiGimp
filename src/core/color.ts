/** Couleur RGBA 8 bits par canal, alpha non prémultiplié (0 = transparent, 255 = opaque). */
export interface Rgba {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

const clampByte = (v: number): number => Math.min(255, Math.max(0, Math.round(v)));

export function rgba(r: number, g: number, b: number, a = 255): Rgba {
  return { r: clampByte(r), g: clampByte(g), b: clampByte(b), a: clampByte(a) };
}

export const BLACK: Rgba = rgba(0, 0, 0);
export const WHITE: Rgba = rgba(255, 255, 255);
export const TRANSPARENT: Rgba = rgba(0, 0, 0, 0);

export function colorEquals(a: Rgba, b: Rgba): boolean {
  return a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;
}

const hex2 = (v: number): string => v.toString(16).padStart(2, '0');

/** `#rrggbb` (l'alpha est ignoré). */
export function toHex(c: Rgba): string {
  return `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
}

/** Lit `#rgb` ou `#rrggbb` ; `null` si invalide. */
export function fromHex(hex: string, alpha = 255): Rgba | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1]!;
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return rgba((n >> 16) & 255, (n >> 8) & 255, n & 255, alpha);
}

/** Teinte / saturation / valeur : h en degrés [0, 360), s et v dans [0, 1]. */
export interface Hsv {
  readonly h: number;
  readonly s: number;
  readonly v: number;
}

/**
 * RGB → TSV. Pour un gris (s = 0) ou le noir (v = 0), la teinte est indéfinie :
 * `fallbackHue` est alors conservée (utile pour ne pas faire sauter le curseur de teinte).
 */
export function rgbToHsv(c: Rgba, fallbackHue = 0): Hsv {
  const r = c.r / 255;
  const g = c.g / 255;
  const b = c.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = fallbackHue;
  if (d > 0) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

/** TSV → RGB (alpha fourni à part). */
export function hsvToRgb(hsv: Hsv, alpha = 255): Rgba {
  const h = (((hsv.h % 360) + 360) % 360) / 60;
  const s = Math.min(1, Math.max(0, hsv.s));
  const v = Math.min(1, Math.max(0, hsv.v));
  const c = v * s;
  const x = c * (1 - Math.abs((h % 2) - 1));
  const m = v - c;
  const [r, g, b] =
    h < 1
      ? [c, x, 0]
      : h < 2
        ? [x, c, 0]
        : h < 3
          ? [0, c, x]
          : h < 4
            ? [0, x, c]
            : h < 5
              ? [x, 0, c]
              : [c, 0, x];
  return rgba((r + m) * 255, (g + m) * 255, (b + m) * 255, alpha);
}
