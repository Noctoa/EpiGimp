import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import type { Rgba } from '../color';
import { BLEND_MODES, type BlendMode } from '../document/blend-mode';
import { ImageDocument } from '../document/document';
import { Layer, assertValidSize, type LayerProps } from '../document/layer';
import { decodePng, encodePng, type PngEncodeOptions } from './png';

/**
 * Format projet `.epg` : une archive zip contenant
 *
 * - `mimetype` (non compressé, en premier) : `application/x-epigimp` ;
 * - `document.json` : dimensions, couche active et propriétés des couches (du bas vers le haut) ;
 * - `layers/<n>.png` : les pixels de chaque couche, PNG RGBA sans perte.
 *
 * Même principe que le format OpenRaster : lisible avec n'importe quel outil zip.
 */
export const EPG_MIME = 'application/x-epigimp';
export const EPG_FORMAT_VERSION = 1;

export class ProjectError extends Error {
  override name = 'ProjectError';
}

/** Couche d'un projet : propriétés et pixels. */
export interface ProjectLayer extends LayerProps {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/**
 * Contenu d'un projet sous forme de données simples (transférables à un worker).
 * `layers[0]` est la couche du bas.
 */
export interface ProjectData {
  width: number;
  height: number;
  /** Index de la couche active, `null` s'il n'y en a pas. */
  activeLayer: number | null;
  layers: ProjectLayer[];
}

/** Ce qui est écrit dans `document.json`. */
interface DocumentJson {
  format: 'epigimp';
  version: number;
  width: number;
  height: number;
  activeLayer: number | null;
  layers: (Omit<LayerProps, 'lockAlpha'> & {
    lockAlpha?: boolean;
    width: number;
    height: number;
    src: string;
  })[];
}

// --- Document ↔ données ------------------------------------------------------

/**
 * Instantané du document. Les buffers de pixels sont **partagés** avec les couches
 * (`copy: true` pour les dupliquer, par exemple avant de les transférer à un worker).
 */
export function documentToProject(
  doc: ImageDocument,
  options: { copy?: boolean } = {},
): ProjectData {
  const active = doc.activeLayerId === null ? -1 : doc.indexOfLayer(doc.activeLayerId);
  return {
    width: doc.width,
    height: doc.height,
    activeLayer: active >= 0 ? active : null,
    layers: doc.layers.map((l) => ({
      ...l.props(),
      width: l.width,
      height: l.height,
      data: options.copy ? l.data.slice() : l.data,
    })),
  };
}

/** Construit un document (les buffers sont repris sans copie). */
export function projectToDocument(
  project: ProjectData,
  colors: { foreground?: Rgba; background?: Rgba } = {},
): ImageDocument {
  const doc = new ImageDocument(project.width, project.height, colors);
  project.layers.forEach((l, i) => {
    const { width, height, data, ...props } = l;
    doc.addLayer(new Layer(width, height, { ...props, data }), i);
  });
  const active = project.activeLayer === null ? null : doc.layers[project.activeLayer];
  doc.setActiveLayer(active?.id ?? null);
  return doc;
}

// --- Encodage ----------------------------------------------------------------

export function encodeProject(project: ProjectData, options: PngEncodeOptions = {}): Uint8Array {
  const json: DocumentJson = {
    format: 'epigimp',
    version: EPG_FORMAT_VERSION,
    width: project.width,
    height: project.height,
    activeLayer: project.activeLayer,
    layers: project.layers.map((l, i) => ({
      name: l.name,
      width: l.width,
      height: l.height,
      offsetX: l.offsetX,
      offsetY: l.offsetY,
      opacity: l.opacity,
      visible: l.visible,
      blendMode: l.blendMode,
      lockAlpha: l.lockAlpha,
      src: `layers/${i}.png`,
    })),
  };
  // Le PNG est déjà compressé : on le range tel quel dans le zip.
  const files: Zippable = {
    mimetype: [strToU8(EPG_MIME), { level: 0 }],
    'document.json': strToU8(JSON.stringify(json, null, 2)),
  };
  project.layers.forEach((l, i) => {
    files[json.layers[i]!.src] = [encodePng(l, options), { level: 0 }];
  });
  return zipSync(files);
}

/** Enregistre le document au format `.epg`. */
export function saveProject(doc: ImageDocument, options: PngEncodeOptions = {}): Uint8Array {
  return encodeProject(documentToProject(doc), options);
}

// --- Décodage ----------------------------------------------------------------

/** Vrai si `bytes` commence comme une archive zip (signature `PK\3\4`). */
export function isZip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

export function decodeProject(bytes: Uint8Array): ProjectData {
  if (!isZip(bytes)) throw new ProjectError("ce n'est pas un projet EpiGimp (.epg)");
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new ProjectError('archive du projet corrompue');
  }
  const mime = files['mimetype'];
  if (mime && strFromU8(mime).trim() !== EPG_MIME) {
    throw new ProjectError("ce n'est pas un projet EpiGimp (.epg)");
  }
  const raw = files['document.json'];
  if (!raw) throw new ProjectError('document.json manquant dans le projet');
  let parsed: unknown;
  try {
    parsed = JSON.parse(strFromU8(raw));
  } catch {
    throw new ProjectError('document.json illisible');
  }
  const json = validateJson(parsed);

  const layers = json.layers.map((l, i): ProjectLayer => {
    const png = files[l.src];
    if (!png) throw new ProjectError(`pixels de la couche ${i} manquants (${l.src})`);
    const image = (() => {
      try {
        return decodePng(png);
      } catch (e) {
        throw new ProjectError(`pixels de la couche ${i} illisibles : ${(e as Error).message}`);
      }
    })();
    if (image.width !== l.width || image.height !== l.height) {
      throw new ProjectError(
        `couche ${i} : image de ${image.width} × ${image.height}, ${l.width} × ${l.height} attendu`,
      );
    }
    return {
      name: l.name,
      width: l.width,
      height: l.height,
      offsetX: l.offsetX,
      offsetY: l.offsetY,
      opacity: l.opacity,
      visible: l.visible,
      blendMode: l.blendMode,
      // Absent des fichiers écrits avant l'issue #9.
      lockAlpha: l.lockAlpha ?? false,
      data: image.data,
    };
  });
  return { width: json.width, height: json.height, activeLayer: json.activeLayer, layers };
}

/** Ouvre un fichier `.epg`. */
export function loadProject(
  bytes: Uint8Array,
  colors: { foreground?: Rgba; background?: Rgba } = {},
): ImageDocument {
  return projectToDocument(decodeProject(bytes), colors);
}

function validateJson(value: unknown): DocumentJson {
  const fail = (msg: string): never => {
    throw new ProjectError(`document.json invalide : ${msg}`);
  };
  if (!isObject(value) || value['format'] !== 'epigimp') return fail('format inconnu');
  const version = value['version'];
  if (typeof version !== 'number') return fail('version manquante');
  if (version > EPG_FORMAT_VERSION) {
    throw new ProjectError(
      `projet créé par une version plus récente d'EpiGimp (format ${version})`,
    );
  }
  const { width, height, layers, activeLayer } = value;
  checkSize(width, height, 'canevas', fail);
  if (!Array.isArray(layers)) return fail('liste des couches manquante');
  if (
    activeLayer !== null &&
    !(
      Number.isInteger(activeLayer) &&
      (activeLayer as number) >= 0 &&
      (activeLayer as number) < layers.length
    )
  ) {
    return fail(`couche active invalide (${String(activeLayer)})`);
  }
  layers.forEach((l: unknown, i) => {
    const where = `couche ${i}`;
    if (!isObject(l)) return fail(where);
    checkSize(l['width'], l['height'], where, fail);
    if (typeof l['name'] !== 'string') fail(`${where} : nom`);
    if (typeof l['src'] !== 'string') fail(`${where} : fichier de pixels`);
    for (const k of ['offsetX', 'offsetY'] as const) {
      if (!Number.isInteger(l[k])) fail(`${where} : ${k}`);
    }
    const opacity = l['opacity'];
    if (typeof opacity !== 'number' || !(opacity >= 0 && opacity <= 1)) fail(`${where} : opacité`);
    if (typeof l['visible'] !== 'boolean') fail(`${where} : visibilité`);
    if (l['lockAlpha'] !== undefined && typeof l['lockAlpha'] !== 'boolean') {
      fail(`${where} : verrou de l'alpha`);
    }
    if (!BLEND_MODES.includes(l['blendMode'] as BlendMode)) {
      fail(`${where} : mode de fusion « ${String(l['blendMode'])} » inconnu`);
    }
  });
  return value as unknown as DocumentJson;
}

function checkSize(w: unknown, h: unknown, where: string, fail: (msg: string) => never): void {
  try {
    assertValidSize(w as number, h as number);
  } catch (e) {
    fail(`${where} : ${(e as Error).message}`);
  }
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
