/**
 * Transformation entre coordonnées écran (pixels CSS, relatifs au canvas d'affichage)
 * et coordonnées document : `screen = doc * zoom + pan`.
 */
export interface ViewTransform {
  readonly zoom: number;
  readonly panX: number;
  readonly panY: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export const MIN_ZOOM = 0.01;
export const MAX_ZOOM = 32;

/** Niveaux utilisés par les raccourcis + / - (proches de ceux de GIMP). */
export const ZOOM_PRESETS = [
  0.01, 0.02, 0.03, 0.05, 0.0625, 0.083, 0.125, 0.167, 0.25, 0.333, 0.5, 0.667, 1, 1.5, 2, 3, 4,
  5.5, 8, 11, 16, 23, 32,
] as const;

export const IDENTITY_VIEW: ViewTransform = { zoom: 1, panX: 0, panY: 0 };

export const clampZoom = (zoom: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

export function screenToDoc(view: ViewTransform, p: Point): Point {
  return { x: (p.x - view.panX) / view.zoom, y: (p.y - view.panY) / view.zoom };
}

export function docToScreen(view: ViewTransform, p: Point): Point {
  return { x: p.x * view.zoom + view.panX, y: p.y * view.zoom + view.panY };
}

/** Change le zoom en gardant fixe le point écran `anchor` (le curseur). */
export function zoomAt(view: ViewTransform, zoom: number, anchor: Point): ViewTransform {
  const z = clampZoom(zoom);
  const docPoint = screenToDoc(view, anchor);
  return { zoom: z, panX: anchor.x - docPoint.x * z, panY: anchor.y - docPoint.y * z };
}

/** Niveau prédéfini suivant (`direction = 1`) ou précédent (`-1`). */
export function stepZoom(zoom: number, direction: 1 | -1): number {
  const eps = 1e-6;
  if (direction > 0) return ZOOM_PRESETS.find((z) => z > zoom + eps) ?? MAX_ZOOM;
  return [...ZOOM_PRESETS].reverse().find((z) => z < zoom - eps) ?? MIN_ZOOM;
}

export function panBy(view: ViewTransform, dx: number, dy: number): ViewTransform {
  return { zoom: view.zoom, panX: view.panX + dx, panY: view.panY + dy };
}

/** Centre le document dans le viewport, au zoom donné. */
export function centerAt(doc: Size, viewport: Size, zoom: number): ViewTransform {
  const z = clampZoom(zoom);
  return {
    zoom: z,
    panX: (viewport.width - doc.width * z) / 2,
    panY: (viewport.height - doc.height * z) / 2,
  };
}

/**
 * Zoom qui fait tenir tout le document dans le viewport (marge en pixels écran),
 * sans dépasser 100 %, centré.
 */
export function fitToViewport(doc: Size, viewport: Size, margin = 32): ViewTransform {
  const availW = Math.max(1, viewport.width - 2 * margin);
  const availH = Math.max(1, viewport.height - 2 * margin);
  const zoom = Math.min(1, availW / doc.width, availH / doc.height);
  return centerAt(doc, viewport, zoom);
}

/**
 * Empêche de perdre l'image : au moins `keep` pixels écran (ou toute l'image si elle
 * est plus petite) restent visibles sur chaque axe.
 */
export function clampPan(view: ViewTransform, doc: Size, viewport: Size, keep = 64): ViewTransform {
  const clampAxis = (pan: number, docLen: number, vpLen: number): number => {
    const len = docLen * view.zoom;
    const k = Math.min(keep, len, vpLen);
    return Math.min(vpLen - k, Math.max(k - len, pan));
  };
  return {
    zoom: view.zoom,
    panX: clampAxis(view.panX, doc.width, viewport.width),
    panY: clampAxis(view.panY, doc.height, viewport.height),
  };
}

/** Rectangle des pixels document visibles (entiers, peut déborder du document). */
export function visibleDocRect(view: ViewTransform, viewport: Size) {
  const tl = screenToDoc(view, { x: 0, y: 0 });
  const br = screenToDoc(view, { x: viewport.width, y: viewport.height });
  const x = Math.floor(tl.x);
  const y = Math.floor(tl.y);
  return { x, y, width: Math.ceil(br.x) - x, height: Math.ceil(br.y) - y };
}
