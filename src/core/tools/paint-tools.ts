import type { Point } from '../view/view-transform';
import { pickColor, type ColorPickerOptions } from './color-picker-tool';
import { StrokeInterpolator, type StrokePoint } from './interpolate';
import { Stroke, snapToPixelGrid, type DabShape, type StrokeMode } from './stroke';
import type { Overlay, PointerInput, Tool, ToolContext } from './tool';

export interface PaintOptions {
  /** Diamètre en pixels. */
  size: number;
  /** 0..1 (ignoré par le crayon). */
  hardness: number;
  /** 0..1. */
  opacity: number;
  /** La pression du stylet module la taille. */
  pressureSize: boolean;
}

const QUICK_PICK: ColorPickerOptions = { sampleMerged: true, radius: 0, target: 'foreground' };

export const MIN_BRUSH_SIZE = 1;
export const MAX_BRUSH_SIZE = 1000;

/** Base commune du pinceau, du crayon et de la gomme. */
abstract class PaintTool implements Tool<PaintOptions> {
  abstract readonly id: string;
  abstract readonly label: string;
  abstract readonly shortcut: string;
  abstract options: PaintOptions;
  protected abstract readonly mode: StrokeMode;
  protected abstract readonly aliased: boolean;
  /** Espacement des tampons, en fraction du diamètre. */
  protected readonly spacingRatio: number = 0.1;

  private stroke: Stroke | null = null;
  private interpolator: StrokeInterpolator | null = null;

  get busy(): boolean {
    return this.stroke !== null;
  }

  private sizeAt(pressure: number): number {
    const p = this.options.pressureSize ? pressure : 1;
    return Math.max(MIN_BRUSH_SIZE, this.options.size * p);
  }

  private shapeAt(pressure: number): DabShape {
    return {
      radius: this.sizeAt(pressure) / 2,
      hardness: this.options.hardness,
      aliased: this.aliased,
    };
  }

  onPointerDown(input: PointerInput, ctx: ToolContext): void {
    if (input.button !== 'primary' || this.stroke) return;
    // Ctrl + clic : pipette rapide sur l'image composée (comme dans GIMP).
    if (input.ctrl) {
      pickColor(ctx, { ...input, ctrl: false }, QUICK_PICK);
      return;
    }
    const layer = ctx.doc.activeLayer;
    if (!layer) return;
    this.stroke = new Stroke(ctx.doc, layer, {
      mode: this.mode,
      // La gomme ne peint que sur un alpha verrouillé, avec l'arrière-plan (comme GIMP).
      color: this.mode === 'erase' ? ctx.doc.background : ctx.doc.foreground,
      opacity: this.options.opacity,
      label: this.label,
    });
    this.interpolator = new StrokeInterpolator((p) =>
      Math.max(0.5, this.sizeAt(p) * this.spacingRatio),
    );
    this.paint(input);
  }

  onPointerMove(input: PointerInput): void {
    this.paint(input);
  }

  onPointerUp(input: PointerInput, ctx: ToolContext): void {
    if (!this.stroke) return;
    this.paint(input);
    this.stroke.commit(ctx.history);
    this.stroke = null;
    this.interpolator = null;
  }

  cancel(): void {
    this.stroke?.cancel();
    this.stroke = null;
    this.interpolator = null;
  }

  deactivate(ctx: ToolContext): void {
    if (this.stroke) {
      this.stroke.commit(ctx.history);
      this.stroke = null;
      this.interpolator = null;
    }
  }

  getOverlay(hover: Point | null): Overlay | null {
    if (!hover) return null;
    const radius = this.options.size / 2;
    // Le crayon cale ses tampons sur la grille : l'aperçu suit le même calage.
    const center = this.aliased ? snapToPixelGrid(hover, this.options.size) : hover;
    return { kind: 'circle', center, radius };
  }

  private paint(input: PointerInput): void {
    if (!this.stroke || !this.interpolator) return;
    const point: StrokePoint = { x: input.x, y: input.y, pressure: input.pressure };
    for (const dab of this.interpolator.add(point)) {
      this.stroke.dab(dab.x, dab.y, this.shapeAt(dab.pressure));
    }
    this.stroke.flush();
  }
}

export class BrushTool extends PaintTool {
  readonly id = 'brush';
  readonly label = 'Pinceau';
  readonly shortcut = 'P';
  protected readonly mode = 'paint';
  protected readonly aliased = false;
  options: PaintOptions = { size: 20, hardness: 0.6, opacity: 1, pressureSize: true };
}

export class PencilTool extends PaintTool {
  readonly id = 'pencil';
  readonly label = 'Crayon';
  readonly shortcut = 'N';
  protected readonly mode = 'paint';
  protected readonly aliased = true;
  // Bord dur : tampons plus serrés pour que le contour reste lisse (< 0,2 px d'écart).
  protected override readonly spacingRatio = 0.05;
  options: PaintOptions = { size: 1, hardness: 1, opacity: 1, pressureSize: false };
}

export class EraserTool extends PaintTool {
  readonly id = 'eraser';
  readonly label = 'Gomme';
  readonly shortcut = 'Shift+E';
  protected readonly mode = 'erase';
  protected readonly aliased = false;
  options: PaintOptions = { size: 30, hardness: 0.8, opacity: 1, pressureSize: true };
}
