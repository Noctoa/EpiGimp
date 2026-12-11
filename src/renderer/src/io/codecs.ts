import {
  FORMAT_LABELS,
  ImageDocument,
  Layer,
  MAX_DIMENSION,
  detectFormat,
  documentToProject,
  flattenDocument,
  formatFromPath,
  projectToDocument,
  type ExportFormat,
  type OpenFormat,
  type RgbaImage,
} from '@core/index';
import { fileOp } from '../workers/file-worker-client';

export interface ExportOptions {
  /** JPEG / WebP : qualité, 0 à 100. */
  quality: number;
  /** PNG : niveau de compression, 0 à 9. */
  compression: number;
}

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = { quality: 90, compression: 6 };

const MIME: Record<ExportFormat, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

export class UnsupportedFileError extends Error {
  override name = 'UnsupportedFileError';
}

type Colors = { foreground: ImageDocument['foreground']; background: ImageDocument['background'] };

/**
 * Décode un fichier ouvert. Le format est détecté d'après le contenu (une image
 * mal nommée s'ouvre quand même), sinon d'après l'extension.
 */
export async function decodeFile(
  name: string,
  bytes: Uint8Array,
  colors: Colors,
): Promise<{ doc: ImageDocument; format: OpenFormat }> {
  const format = detectFormat(bytes) ?? formatFromPath(name);
  if (!format) throw new UnsupportedFileError(`format de « ${name} » non reconnu`);

  if (format === 'epg') {
    const project = await fileOp({ op: 'decodeProject', bytes });
    return { doc: projectToDocument(project, colors), format };
  }
  // PNG : décodeur du moteur, sans perte même sur les pixels semi-transparents.
  const image =
    format === 'png'
      ? await fileOp({ op: 'decodePng', bytes })
      : await decodeWithBrowser(bytes, format);
  return { doc: imageToDocument(image, name, colors), format };
}

/** Document d'une seule couche, nommée d'après le fichier (comme GIMP). */
function imageToDocument(image: RgbaImage, name: string, colors: Colors): ImageDocument {
  const doc = new ImageDocument(image.width, image.height, colors);
  doc.addLayer(new Layer(image.width, image.height, { name, data: image.data }));
  return doc;
}

/** JPEG, WebP, BMP : codecs de Chromium (orientation EXIF appliquée). */
async function decodeWithBrowser(bytes: Uint8Array, format: OpenFormat): Promise<RgbaImage> {
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>]);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob, {
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    });
  } catch {
    throw new UnsupportedFileError(`${FORMAT_LABELS[format]} illisible ou corrompue`);
  }
  try {
    const { width, height } = bitmap;
    if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
      throw new UnsupportedFileError(
        `image trop grande (${width} × ${height}, maximum ${MAX_DIMENSION} px de côté)`,
      );
    }
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D indisponible');
    ctx.drawImage(bitmap, 0, 0);
    return { width, height, data: ctx.getImageData(0, 0, width, height).data };
  } finally {
    bitmap.close();
  }
}

/** Projet `.epg` (encodé dans le worker, sur une copie des pixels). */
export function encodeProjectFile(doc: ImageDocument): Promise<Uint8Array> {
  return fileOp({ op: 'encodeProject', project: documentToProject(doc, { copy: true }) });
}

/**
 * Image aplatie. PNG : encodeur du moteur (sans perte). JPEG : la transparence
 * est remplacée par la couleur d'arrière-plan. WebP : canvas du navigateur.
 */
export async function encodeExportFile(
  doc: ImageDocument,
  format: ExportFormat,
  options: ExportOptions,
): Promise<Uint8Array> {
  if (format === 'png') {
    return fileOp({
      op: 'encodePng',
      image: flattenDocument(doc),
      options: { level: options.compression },
    });
  }
  const image = flattenDocument(doc, format === 'jpeg' ? doc.background : undefined);
  const canvas = new OffscreenCanvas(image.width, image.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponible');
  ctx.putImageData(
    new ImageData(image.data as Uint8ClampedArray<ArrayBuffer>, image.width, image.height),
    0,
    0,
  );
  const blob = await canvas.convertToBlob({ type: MIME[format], quality: options.quality / 100 });
  if (blob.type !== MIME[format]) throw new Error(`encodage ${format.toUpperCase()} indisponible`);
  return new Uint8Array(await blob.arrayBuffer());
}
