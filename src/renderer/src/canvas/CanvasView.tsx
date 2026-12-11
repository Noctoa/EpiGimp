import {
  clampPan,
  fitToViewport,
  panBy,
  screenToDoc,
  stepZoom,
  zoomAt,
  type Editor,
  type Point,
  type PointerInput,
  type ViewTransform,
} from '@core/index';
import { useEffect, useRef } from 'react';
import { useEditorDocument } from '../hooks/useFiles';
import { isTextInput } from '../utils/dom';
import { DocumentRenderer } from './DocumentRenderer';

export interface CanvasViewProps {
  editor: Editor;
  /** Zoom courant, à chaque changement. */
  onZoomChange?: (zoom: number) => void;
  /** Position du curseur en coordonnées document (`null` hors du canvas). */
  onCursorMove?: (point: Point | null) => void;
}

/** Pixels par « ligne » quand la molette défile en lignes (deltaMode = 1). */
const LINE_HEIGHT = 16;
/** Sensibilité du zoom à la molette : facteur = exp(-deltaY * k). */
const WHEEL_ZOOM_SPEED = 0.0025;

/**
 * Zone d'affichage du document : rendu, zoom (Ctrl + molette, + / - / 1, Ctrl+Maj+J),
 * pan (espace + glisser, clic molette, molette, Maj + molette) et transmission des
 * gestes à l'outil actif (clic gauche ; Échap annule le geste en cours).
 */
export function CanvasView({ editor, onZoomChange, onCursorMove }: CanvasViewProps) {
  // Un nouveau document (fichier ouvert) recrée le renderer et réajuste la vue.
  const { doc } = useEditorDocument(editor);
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
    // Tant que l'utilisateur n'a pas navigué, l'image reste ajustée au viewport
    // (premier affichage, CSS chargé après coup, redimensionnement de la fenêtre).
    let autoFit = true;
    let spaceDown = false;
    let drag: { pointerId: number; last: Point } | null = null;
    /** Pointeur qui dessine avec l'outil actif. */
    let toolPointer: number | null = null;
    let lastPointer: Point | null = null;

    const hoverDoc = (): Point | null =>
      lastPointer && screenToDoc(renderer.currentView, lastPointer);
    const updateOverlay = () => {
      renderer.setOverlay(drag || spaceDown ? null : editor.getOverlay(hoverDoc()));
    };

    const setView = (view: ViewTransform) => {
      const clamped = clampPan(view, doc, renderer.viewportSize);
      renderer.setView(clamped);
      editor.zoom = clamped.zoom;
      callbacks.current.onZoomChange?.(clamped.zoom);
      if (lastPointer) callbacks.current.onCursorMove?.(screenToDoc(clamped, lastPointer));
      updateOverlay();
    };
    const fit = () => setView(fitToViewport(doc, renderer.viewportSize));
    /** Changement de vue décidé par l'utilisateur : on arrête l'ajustement auto. */
    const navigate = (view: ViewTransform) => {
      autoFit = false;
      setView(view);
    };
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
      updateOverlay();
    };
    const toInput = (e: PointerEvent): PointerInput => {
      const p = screenToDoc(renderer.currentView, localPoint(e));
      return {
        x: p.x,
        y: p.y,
        // Souris : pression fixe ; stylet : pression réelle (0 possible au contact).
        pressure: e.pointerType === 'pen' ? Math.max(0.05, e.pressure) : 1,
        button: e.button === 2 ? 'secondary' : e.button === 1 ? 'middle' : 'primary',
        shift: e.shiftKey,
        ctrl: e.ctrlKey || e.metaKey,
        alt: e.altKey,
        time: e.timeStamp,
      };
    };
    const offTools = editor.events.on('tools', updateOverlay);

    // --- Taille du viewport ---------------------------------------------------
    const observer = new ResizeObserver(() => {
      const { clientWidth, clientHeight } = container;
      renderer.resize(clientWidth, clientHeight, window.devicePixelRatio || 1);
      if (clientWidth === 0 || clientHeight === 0) return;
      if (autoFit) fit();
      else setView(renderer.currentView);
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
        navigate(zoomAt(view, view.zoom * Math.exp(-dy * WHEEL_ZOOM_SPEED), localPoint(e)));
      } else if (e.shiftKey) {
        navigate(panBy(view, -(dx || dy), 0));
      } else {
        navigate(panBy(view, -dx, -dy));
      }
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });

    // --- Pointeur : pan (espace + glisser, clic molette) ou outil actif -------
    const onPointerDown = (e: PointerEvent) => {
      if (drag || toolPointer !== null) return;
      if (e.button === 1 || (e.button === 0 && spaceDown)) {
        e.preventDefault();
        drag = { pointerId: e.pointerId, last: localPoint(e) };
        canvas.setPointerCapture(e.pointerId);
        updateCursor();
      } else if (e.button === 0) {
        e.preventDefault();
        toolPointer = e.pointerId;
        canvas.setPointerCapture(e.pointerId);
        editor.pointerDown(toInput(e));
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      const p = localPoint(e);
      lastPointer = p;
      if (drag && e.pointerId === drag.pointerId) {
        navigate(panBy(renderer.currentView, p.x - drag.last.x, p.y - drag.last.y));
        drag.last = p;
        return;
      }
      if (e.pointerId === toolPointer) {
        // Tous les points intermédiaires reçus depuis la dernière frame : trait fidèle.
        const events = e.getCoalescedEvents?.() ?? [];
        for (const ce of events.length ? events : [e]) editor.pointerMove(toInput(ce));
      }
      callbacks.current.onCursorMove?.(screenToDoc(renderer.currentView, p));
      updateOverlay();
    };
    const onPointerUp = (e: PointerEvent) => {
      if (drag && e.pointerId === drag.pointerId) {
        drag = null;
        updateCursor();
      } else if (e.pointerId === toolPointer) {
        toolPointer = null;
        editor.pointerUp(toInput(e));
      }
    };
    const onPointerCancel = (e: PointerEvent) => {
      if (e.pointerId === toolPointer) {
        toolPointer = null;
        editor.cancelGesture();
      }
      onPointerUp(e);
    };
    const onPointerLeave = () => {
      lastPointer = null;
      if (!drag && toolPointer === null) callbacks.current.onCursorMove?.(null);
      updateOverlay();
    };
    // Empêche l'autoscroll du clic molette sous Linux/Windows.
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 1) e.preventDefault();
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('mousedown', onMouseDown);

    // --- Clavier ---------------------------------------------------------------
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTextInput(e.target)) return;
      const view = renderer.currentView;
      const anchor = lastPointer ?? center();
      if (e.key === 'Escape' && editor.gestureInProgress) {
        e.preventDefault();
        toolPointer = null;
        editor.cancelGesture();
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (!spaceDown) {
          spaceDown = true;
          updateCursor();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'KeyJ') {
        e.preventDefault();
        autoFit = true;
        fit();
      } else if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      } else if (e.key === '+' || e.key === '=') {
        navigate(zoomAt(view, stepZoom(view.zoom, 1), anchor));
      } else if (e.key === '-') {
        navigate(zoomAt(view, stepZoom(view.zoom, -1), anchor));
      } else if (e.key === '1') {
        navigate(zoomAt(view, 1, anchor));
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
      offTools();
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      renderer.dispose();
    };
  }, [editor, doc]);

  return (
    <div ref={containerRef} className="canvas-view">
      <canvas ref={canvasRef} className="canvas-view__canvas" />
    </div>
  );
}
