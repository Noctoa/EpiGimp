import { describe, expect, it } from 'vitest';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  clampPan,
  docToScreen,
  fitToViewport,
  screenToDoc,
  stepZoom,
  visibleDocRect,
  zoomAt,
  type ViewTransform,
} from './view-transform';

const view: ViewTransform = { zoom: 2, panX: 10, panY: -20 };

describe('view transform', () => {
  it('converts screen ↔ document both ways', () => {
    const p = { x: 123.5, y: 45.25 };
    expect(screenToDoc(view, p)).toEqual({ x: 56.75, y: 32.625 });
    const back = docToScreen(view, screenToDoc(view, p));
    expect(back.x).toBeCloseTo(p.x);
    expect(back.y).toBeCloseTo(p.y);
  });

  it('zooms around the anchor, which stays fixed', () => {
    const anchor = { x: 300, y: 200 };
    const before = screenToDoc(view, anchor);
    const zoomed = zoomAt(view, 7, anchor);
    expect(zoomed.zoom).toBe(7);
    const after = screenToDoc(zoomed, anchor);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('clamps zoom between 1 % and 3200 %', () => {
    expect(zoomAt(view, 1000, { x: 0, y: 0 }).zoom).toBe(MAX_ZOOM);
    expect(zoomAt(view, 0, { x: 0, y: 0 }).zoom).toBe(MIN_ZOOM);
  });

  it('steps through zoom presets', () => {
    expect(stepZoom(1, 1)).toBe(1.5);
    expect(stepZoom(1, -1)).toBe(0.667);
    expect(stepZoom(0.9, 1)).toBe(1);
    expect(stepZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
    expect(stepZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM);
  });

  it('fits a large document, centered, never above 100 %', () => {
    const fit = fitToViewport({ width: 4000, height: 3000 }, { width: 1064, height: 864 }, 32);
    expect(fit.zoom).toBeCloseTo(0.25);
    expect(fit.panX).toBeCloseTo(32);
    expect(fit.panY).toBeCloseTo(57);
    expect(fitToViewport({ width: 10, height: 10 }, { width: 500, height: 500 }).zoom).toBe(1);
  });

  it('keeps part of the image on screen when panning', () => {
    const doc = { width: 1000, height: 1000 };
    const vp = { width: 800, height: 600 };
    const far = clampPan({ zoom: 1, panX: 5000, panY: -5000 }, doc, vp, 64);
    expect(far.panX).toBe(800 - 64);
    expect(far.panY).toBe(64 - 1000);
    // Une image plus petite que `keep` reste entièrement visible.
    const tiny = clampPan({ zoom: 1, panX: -100, panY: 0 }, { width: 10, height: 10 }, vp, 64);
    expect(tiny.panX).toBe(0);
  });

  it('computes the visible document rect', () => {
    expect(visibleDocRect({ zoom: 2, panX: -10, panY: 0 }, { width: 100, height: 50 })).toEqual({
      x: 5,
      y: 0,
      width: 50,
      height: 25,
    });
  });
});
