import type { Rgba } from '../color';
import { sampleColor } from '../render/sample';
import type { Point } from '../view/view-transform';
import type { Overlay, PointerInput, Tool, ToolContext } from './tool';

export type ColorTarget = 'foreground' | 'background';

export interface ColorPickerOptions {
  /** Lire l'image composée plutôt que la couche active. */
  sampleMerged: boolean;
  /** Rayon de la moyenne (0 = un pixel). */
  radius: number;
  /** Couleur modifiée par un clic ; Ctrl + clic modifie l'autre. */
  target: ColorTarget;
}

export const MAX_PICK_RADIUS = 50;

/** Applique la couleur lue en (input.x, input.y) au premier plan ou à l'arrière-plan. */
export function pickColor(
  ctx: ToolContext,
  input: PointerInput,
  options: ColorPickerOptions,
): Rgba | null {
  const color = sampleColor(ctx.doc, input.x, input.y, {
    merged: options.sampleMerged,
    radius: options.radius,
  });
  if (!color) return null;
  const target = input.ctrl === (options.target === 'foreground') ? 'background' : 'foreground';
  ctx.doc.setColors({ [target]: color });
  return color;
}

/**
 * Pipette : clic (et glisser) pour prendre une couleur. Ne modifie pas l'image,
 * donc rien dans l'historique.
 */
export class ColorPickerTool implements Tool<ColorPickerOptions> {
  readonly id = 'picker';
  readonly label = 'Pipette';
  readonly shortcut = 'O';
  // Image fusionnée par défaut : on prend la couleur qu'on voit à l'écran.
  options: ColorPickerOptions = { sampleMerged: true, radius: 0, target: 'foreground' };
  private picking = false;

  get busy(): boolean {
    return this.picking;
  }

  onPointerDown(input: PointerInput, ctx: ToolContext): void {
    if (input.button !== 'primary') return;
    this.picking = true;
    pickColor(ctx, input, this.options);
  }

  onPointerMove(input: PointerInput, ctx: ToolContext): void {
    if (this.picking) pickColor(ctx, input, this.options);
  }

  onPointerUp(): void {
    this.picking = false;
  }

  cancel(): void {
    this.picking = false;
  }

  getOverlay(hover: Point | null): Overlay | null {
    if (!hover || this.options.radius === 0) return null;
    return {
      kind: 'circle',
      center: { x: Math.floor(hover.x) + 0.5, y: Math.floor(hover.y) + 0.5 },
      radius: this.options.radius + 0.5,
    };
  }
}
