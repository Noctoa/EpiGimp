import type { Rgba } from '../color';
import type { ImageDocument } from '../document/document';
import { compositeAll } from '../render/composite';
import { isZip } from './epg';
import { isPng, type RgbaImage } from './png';

/** Formats que l'on sait ouvrir. */
export type OpenFormat = 'epg' | 'png' | 'jpeg' | 'webp' | 'bmp';
/** Formats d'export (image aplatie). */
export type ExportFormat = 'png' | 'jpeg' | 'webp';

export interface FileFilter {
  name: string;
  extensions: string[];
}

const EXTENSIONS: Record<OpenFormat, string[]> = {
  epg: ['epg'],
  png: ['png'],
  jpeg: ['jpg', 'jpeg', 'jpe', 'jfif'],
  webp: ['webp'],
  bmp: ['bmp', 'dib'],
};

export const FORMAT_LABELS: Record<OpenFormat, string> = {
  epg: 'Projet EpiGimp',
  png: 'Image PNG',
  jpeg: 'Image JPEG',
  webp: 'Image WebP',
  bmp: 'Image BMP',
};

/** Le format gère-t-il la qualité (compression avec perte) ? */
export const isLossy = (format: ExportFormat): boolean => format !== 'png';
/** Le format conserve-t-il la transparence ? */
export const supportsAlpha = (format: ExportFormat): boolean => format !== 'jpeg';

export const OPEN_FILTERS: FileFilter[] = [
  {
    name: 'Toutes les images',
    extensions: Object.values(EXTENSIONS).flat(),
  },
  ...(Object.keys(EXTENSIONS) as OpenFormat[]).map((f) => ({
    name: FORMAT_LABELS[f],
    extensions: EXTENSIONS[f],
  })),
];

export const PROJECT_FILTERS: FileFilter[] = [{ name: FORMAT_LABELS.epg, extensions: ['epg'] }];

export const EXPORT_FORMATS: readonly ExportFormat[] = ['png', 'jpeg', 'webp'];

export const EXPORT_FILTERS: FileFilter[] = EXPORT_FORMATS.map((f) => ({
  name: FORMAT_LABELS[f],
  extensions: EXTENSIONS[f],
}));

/** Nom du fichier sans le dossier (séparateurs `/` et `\`). */
export function baseName(path: string): string {
  return path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
}

/** Extension en minuscules, sans le point (`''` s'il n'y en a pas). */
export function extensionOf(path: string): string {
  const name = baseName(path);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** Remplace (ou ajoute) l'extension : `photo.png` → `photo.epg`. */
export function withExtension(path: string, ext: string): string {
  const name = baseName(path);
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? path.slice(0, path.length - name.length + dot) : path;
  return `${stem}.${ext}`;
}

export function formatFromPath(path: string): OpenFormat | null {
  const ext = extensionOf(path);
  for (const [format, exts] of Object.entries(EXTENSIONS)) {
    if (exts.includes(ext)) return format as OpenFormat;
  }
  return null;
}

export function exportFormatFromPath(path: string): ExportFormat | null {
  const f = formatFromPath(path);
  return f && (EXPORT_FORMATS as readonly string[]).includes(f) ? (f as ExportFormat) : null;
}

/** Format d'après le contenu (signature), plus fiable que l'extension. */
export function detectFormat(bytes: Uint8Array): OpenFormat | null {
  if (isPng(bytes)) return 'png';
  if (isZip(bytes)) return 'epg';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) return 'bmp';
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  return null;
}

/**
 * Aplatit le document pour l'export : composition des couches visibles, puis,
 * si `background` est donné, fusion sur cette couleur opaque (pour le JPEG).
 */
export function flattenDocument(doc: ImageDocument, background?: Rgba): RgbaImage {
  const data = compositeAll(doc);
  if (background) {
    const { r, g, b } = background;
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
  return { width: doc.width, height: doc.height, data };
}
