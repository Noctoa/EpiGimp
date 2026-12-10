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
