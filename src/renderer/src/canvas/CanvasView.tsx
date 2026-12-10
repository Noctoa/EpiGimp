import {
  clampPan,
  fitToViewport,
  panBy,
  screenToDoc,
  stepZoom,
  zoomAt,
  type ImageDocument,
  type Point,
  type ViewTransform,
} from '@core/index';
import { useEffect, useRef } from 'react';
import { DocumentRenderer } from './DocumentRenderer';

export interface CanvasViewProps {
  doc: ImageDocument;
  /** Zoom courant, à chaque changement. */
  onZoomChange?: (zoom: number) => void;
  /** Position du curseur en coordonnées document (`null` hors du canvas). */
  onCursorMove?: (point: Point | null) => void;
}

/** Pixels par « ligne » quand la molette défile en lignes (deltaMode = 1). */
const LINE_HEIGHT = 16;
/** Sensibilité du zoom à la molette : facteur = exp(-deltaY * k). */
const WHEEL_ZOOM_SPEED = 0.0025;

function isTextInput(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

/**
 * Zone d'affichage du document : rendu, zoom (Ctrl + molette, + / - / 1, Ctrl+Maj+J),
 * pan (espace + glisser, clic molette, molette, Maj + molette).
 */
export function CanvasView({ doc, onZoomChange, onCursorMove }: CanvasViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Les callbacks changent à chaque rendu du parent : on garde la dernière version.
  const callbacks = useRef({ onZoomChange, onCursorMove });
  useEffect(() => {
    callbacks.current = { onZoomChange, onCursorMove };
  });

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const renderer = new DocumentRenderer(canvas, doc);
    let fitted = false;
    let spaceDown = false;
    let drag: { pointerId: number; last: Point } | null = null;
    let lastPointer: Point | null = null;

    const setView = (view: ViewTransform) => {
      const clamped = clampPan(view, doc, renderer.viewportSize);
      const zoomChanged = clamped.zoom !== renderer.currentView.zoom;
      renderer.setView(clamped);
      if (zoomChanged || !fitted) callbacks.current.onZoomChange?.(clamped.zoom);
      if (lastPointer) callbacks.current.onCursorMove?.(screenToDoc(clamped, lastPointer));
    };
    const fit = () => setView(fitToViewport(doc, renderer.viewportSize));
    const center = (): Point => ({
      x: renderer.viewportSize.width / 2,
      y: renderer.viewportSize.height / 2,
    });
    const localPoint = (e: { clientX: number; clientY: number }): Point => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const updateCursor = () => {
      canvas.style.cursor = drag ? 'grabbing' : spaceDown ? 'grab' : 'crosshair';
    };

    // --- Taille du viewport ---------------------------------------------------
    const observer = new ResizeObserver(() => {
      const { clientWidth, clientHeight } = container;
      renderer.resize(clientWidth, clientHeight, window.devicePixelRatio || 1);
      if (!fitted && clientWidth > 0 && clientHeight > 0) {
        fit();
        fitted = true;
      } else {
        setView(renderer.currentView);
      }
    });
    observer.observe(container);

    // --- Molette : zoom (Ctrl) ou défilement ------------------------------------
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? LINE_HEIGHT : e.deltaMode === 2 ? container.clientHeight : 1;
      const dx = e.deltaX * unit;
      const dy = e.deltaY * unit;
      const view = renderer.currentView;
      if (e.ctrlKey || e.metaKey) {
        // Pincement sur pavé tactile = Ctrl + molette avec de petits deltas.
        setView(zoomAt(view, view.zoom * Math.exp(-dy * WHEEL_ZOOM_SPEED), localPoint(e)));
      } else if (e.shiftKey) {
        setView(panBy(view, -(dx || dy), 0));
      } else {
        setView(panBy(view, -dx, -dy));
      }
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });

    // --- Pan : espace + glisser, ou clic molette -------------------------------
    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 1 || (e.button === 0 && spaceDown)) {
        e.preventDefault();
        drag = { pointerId: e.pointerId, last: localPoint(e) };
        canvas.setPointerCapture(e.pointerId);
        updateCursor();
      }
      // Les autres boutons iront à l'outil actif (issue #6).
    };
    const onPointerMove = (e: PointerEvent) => {
      const p = localPoint(e);
      lastPointer = p;
      if (drag && e.pointerId === drag.pointerId) {
        setView(panBy(renderer.currentView, p.x - drag.last.x, p.y - drag.last.y));
        drag.last = p;
        return;
      }
      callbacks.current.onCursorMove?.(screenToDoc(renderer.currentView, p));
    };
    const endDrag = (e: PointerEvent) => {
      if (drag && e.pointerId === drag.pointerId) {
        drag = null;
        updateCursor();
      }
    };
    const onPointerLeave = () => {
      lastPointer = null;
      if (!drag) callbacks.current.onCursorMove?.(null);
    };
    // Empêche l'autoscroll du clic molette sous Linux/Windows.
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 1) e.preventDefault();
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('mousedown', onMouseDown);

    // --- Clavier ---------------------------------------------------------------
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTextInput(e.target)) return;
      const view = renderer.currentView;
      const anchor = lastPointer ?? center();
      if (e.code === 'Space') {
        e.preventDefault();
        if (!spaceDown) {
          spaceDown = true;
          updateCursor();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'KeyJ') {
        e.preventDefault();
        fit();
      } else if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      } else if (e.key === '+' || e.key === '=') {
        setView(zoomAt(view, stepZoom(view.zoom, 1), anchor));
      } else if (e.key === '-') {
        setView(zoomAt(view, stepZoom(view.zoom, -1), anchor));
      } else if (e.key === '1') {
        setView(zoomAt(view, 1, anchor));
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceDown = false;
        updateCursor();
      }
    };
    const onBlur = () => {
      spaceDown = false;
      updateCursor();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    updateCursor();

    return () => {
      observer.disconnect();
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', endDrag);
      canvas.removeEventListener('pointercancel', endDrag);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      renderer.dispose();
    };
  }, [doc]);

  return (
    <div ref={containerRef} className="canvas-view">
      <canvas ref={canvasRef} className="canvas-view__canvas" />
    </div>
  );
}
