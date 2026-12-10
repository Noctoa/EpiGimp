import type { ImageDocument } from '../document/document';
import type { History } from '../history/history';
import type { Point } from '../view/view-transform';

/** Événement pointeur déjà converti en coordonnées document (cf. architecture §6). */
export interface PointerInput {
  /** Coordonnées document, flottantes. */
  x: number;
  y: number;
  /** 0..1 ; 1 pour une souris, la pression réelle pour un stylet. */
  pressure: number;
  button: 'primary' | 'secondary' | 'middle';
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  /** Horodatage en ms. */
  time: number;
}

export interface ToolContext {
  doc: ImageDocument;
  history: History;
  zoom: number;
}

/** Aperçu dessiné par le renderer par-dessus l'image, en coordonnées document. */
export type Overlay =
  | { kind: 'circle'; center: Point; radius: number }
  | { kind: 'square'; center: Point; size: number };

export interface Tool<Options extends object = object> {
  readonly id: string;
  readonly label: string;
  /** Raccourci clavier, ex. 'P' ou 'Shift+E'. */
  readonly shortcut?: string;
  options: Options;
  activate?(ctx: ToolContext): void;
  /** Quitte l'outil ; doit terminer proprement un geste en cours. */
  deactivate?(ctx: ToolContext): void;
  onPointerDown(input: PointerInput, ctx: ToolContext): void;
  onPointerMove(input: PointerInput, ctx: ToolContext): void;
  onPointerUp(input: PointerInput, ctx: ToolContext): void;
  /** Annule le geste en cours (Échap, perte du pointeur) sans rien laisser dans l'image. */
  cancel?(ctx: ToolContext): void;
  /** Vrai pendant un geste (entre pointerdown et pointerup). */
  readonly busy?: boolean;
  /** Aperçu à afficher pour un curseur en `hover` (coordonnées document). */
  getOverlay?(hover: Point | null): Overlay | null;
}
