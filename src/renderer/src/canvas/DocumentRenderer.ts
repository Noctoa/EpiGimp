import {
  compositeRect,
  intersectRect,
  isEmptyRect,
  unionRect,
  type ImageDocument,
  type Overlay,
  type Rect,
  type Size,
  type ViewTransform,
} from '@core/index';

const WORKSPACE_COLOR = '#3c3c3c';
const BORDER_COLOR = '#111';
const CHECK_SIZE = 8; // pixels CSS
const CHECK_LIGHT = '#999';
const CHECK_DARK = '#666';

const EMPTY: Rect = { x: 0, y: 0, width: 0, height: 0 };

/**
 * Affichage impératif d'un document dans un `<canvas>` (cf. docs/architecture.md §4).
 *
 * - les couches sont composées dans un buffer de la taille de l'image, uniquement
 *   sur les rectangles sales signalés par le document ;
 * - le canvas d'affichage a la taille du viewport : zoom et pan ne font que redessiner.
 */
export class DocumentRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly image: OffscreenCanvas;
  private readonly imageCtx: OffscreenCanvasRenderingContext2D;
  private readonly imageData: ImageData;
  private readonly checker: CanvasPattern;
  private readonly unsubscribe: () => void;

  private view: ViewTransform = { zoom: 1, panX: 0, panY: 0 };
  private overlay: Overlay | null = null;
  private viewport: Size = { width: 0, height: 0 };
  private dpr = 1;
  private imageDirty: Rect;
  private viewDirty = true;
  private frame = 0;
  private disposed = false;

  /** Durée (ms) du dernier rendu, pour le diagnostic. */
  lastFrameMs = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly doc: ImageDocument,
  ) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D indisponible');
    this.ctx = ctx;

    this.image = new OffscreenCanvas(doc.width, doc.height);
    const imageCtx = this.image.getContext('2d');
    if (!imageCtx) throw new Error('OffscreenCanvas 2D indisponible');
    this.imageCtx = imageCtx;
    this.imageData = new ImageData(doc.width, doc.height);
    this.checker = createChecker(ctx);

    this.imageDirty = doc.bounds;
    this.unsubscribe = doc.events.on('pixels', ({ rect }) => this.invalidateImage(rect));
    this.requestFrame();
  }

  get currentView(): ViewTransform {
    return this.view;
  }

  get viewportSize(): Size {
    return this.viewport;
  }

  setView(view: ViewTransform): void {
    this.view = view;
    this.invalidateView();
  }

  /** Aperçu de l'outil (contour du pinceau…), dessiné par-dessus l'image. */
  setOverlay(overlay: Overlay | null): void {
    if (overlay === null && this.overlay === null) return;
    this.overlay = overlay;
    this.invalidateView();
  }

  /** Taille du viewport en pixels CSS et densité de l'écran. */
  resize(width: number, height: number, dpr: number): void {
    this.viewport = { width, height };
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(width * dpr));
    this.canvas.height = Math.max(1, Math.round(height * dpr));
    this.invalidateView();
  }

  invalidateImage(rect: Rect): void {
    this.imageDirty = unionRect(this.imageDirty, rect);
    this.requestFrame();
  }

  invalidateView(): void {
    this.viewDirty = true;
    this.requestFrame();
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribe();
    cancelAnimationFrame(this.frame);
  }

  private requestFrame(): void {
    if (this.frame || this.disposed) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  private render(): void {
    const t0 = performance.now();
    const dirty = intersectRect(this.imageDirty, this.doc.bounds);
    if (!isEmptyRect(dirty)) {
      compositeRect(this.doc, dirty, this.imageData.data);
      this.imageCtx.putImageData(this.imageData, 0, 0, dirty.x, dirty.y, dirty.width, dirty.height);
      this.viewDirty = true;
    }
    this.imageDirty = EMPTY;

    if (this.viewDirty) {
      this.viewDirty = false;
      this.drawViewport();
    }
    this.lastFrameMs = performance.now() - t0;
  }

  private drawViewport(): void {
    const { ctx, dpr, doc } = this;
    const { zoom } = this.view;
    // Pan aligné sur les pixels physiques : évite le flou à 100 % et au-delà.
    const tx = Math.round(this.view.panX * dpr);
    const ty = Math.round(this.view.panY * dpr);
    const scale = zoom * dpr;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = WORKSPACE_COLOR;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    // Rectangle de l'image en pixels physiques.
    const x = tx;
    const y = ty;
    const w = doc.width * scale;
    const h = doc.height * scale;

    // Damier de transparence, en espace écran, ancré sur le coin de l'image.
    this.checker.setTransform(new DOMMatrix([dpr, 0, 0, dpr, x, y]));
    ctx.fillStyle = this.checker;
    ctx.fillRect(x, y, w, h);

    // Image : pixelisée à partir de 100 %, lissée en dessous.
    ctx.imageSmoothingEnabled = zoom < 1;
    ctx.imageSmoothingQuality = 'medium';
    ctx.setTransform(scale, 0, 0, scale, tx, ty);
    ctx.drawImage(this.image, 0, 0);

    // Bordure, 1 pixel physique à l'extérieur de l'image.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = BORDER_COLOR;
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);

    if (this.overlay) this.drawOverlay(this.overlay, scale, tx, ty);
  }

  /** Contour bicolore (noir + blanc) lisible sur n'importe quel fond. */
  private drawOverlay(overlay: Overlay, scale: number, tx: number, ty: number): void {
    const { ctx, dpr } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    if (overlay.kind === 'circle') {
      const r = Math.max(2 * dpr, overlay.radius * scale);
      ctx.arc(overlay.center.x * scale + tx, overlay.center.y * scale + ty, r, 0, Math.PI * 2);
    } else {
      // Même calage sur la grille que le crayon.
      const odd = Math.round(overlay.size) % 2 === 1;
      const cx = odd ? Math.floor(overlay.center.x) + 0.5 : Math.round(overlay.center.x);
      const cy = odd ? Math.floor(overlay.center.y) + 0.5 : Math.round(overlay.center.y);
      const half = overlay.size / 2;
      const x0 = Math.round((cx - half) * scale + tx);
      const y0 = Math.round((cy - half) * scale + ty);
      const size = Math.max(2 * dpr, Math.round(overlay.size * scale));
      ctx.rect(x0 + 0.5, y0 + 0.5, size - 1, size - 1);
    }
    ctx.lineWidth = 3 * dpr;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.stroke();
    ctx.lineWidth = dpr;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.stroke();
  }
}

function createChecker(ctx: CanvasRenderingContext2D): CanvasPattern {
  const tile = new OffscreenCanvas(CHECK_SIZE * 2, CHECK_SIZE * 2);
  const t = tile.getContext('2d');
  if (!t) throw new Error('OffscreenCanvas 2D indisponible');
  t.fillStyle = CHECK_LIGHT;
  t.fillRect(0, 0, CHECK_SIZE * 2, CHECK_SIZE * 2);
  t.fillStyle = CHECK_DARK;
  t.fillRect(CHECK_SIZE, 0, CHECK_SIZE, CHECK_SIZE);
  t.fillRect(0, CHECK_SIZE, CHECK_SIZE, CHECK_SIZE);
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) throw new Error('Impossible de créer le damier');
  return pattern;
}
