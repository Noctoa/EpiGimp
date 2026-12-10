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
