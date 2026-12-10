import type { ImageDocument } from './document/document';
import { Emitter } from './events';
import { History, type HistoryOptions } from './history/history';
import { ColorPickerTool } from './tools/color-picker-tool';
import { BrushTool, EraserTool, PencilTool } from './tools/paint-tools';
import type { Overlay, PointerInput, Tool, ToolContext } from './tools/tool';
import type { Point } from './view/view-transform';

export interface EditorEvents {
  /** Outil actif ou options d'un outil modifiés. */
  tools: void;
}

/**
 * État applicatif autour d'un document : historique, outils, outil actif
 * (cf. architecture §8). Point d'entrée unique pour l'interface.
 */
export class Editor {
  readonly events = new Emitter<EditorEvents>();
  readonly history: History;
  readonly tools: readonly Tool[];
  private _activeTool: Tool;
  private _version = 0;
  /** Zoom courant de la vue, transmis aux outils. */
  zoom = 1;

  constructor(
    readonly doc: ImageDocument,
    options: { history?: HistoryOptions; tools?: Tool[] } = {},
  ) {
    this.history = new History(doc, options.history);
    this.tools = options.tools ?? [
      new BrushTool(),
      new PencilTool(),
      new EraserTool(),
      new ColorPickerTool(),
    ];
    if (this.tools.length === 0) throw new Error('au moins un outil est requis');
    this._activeTool = this.tools[0]!;
  }

  /** Incrémenté à chaque événement `tools` (pour `useSyncExternalStore`). */
  get version(): number {
    return this._version;
  }

  get activeTool(): Tool {
    return this._activeTool;
  }

  private get ctx(): ToolContext {
    return { doc: this.doc, history: this.history, zoom: this.zoom };
  }

  getTool(id: string): Tool | undefined {
    return this.tools.find((t) => t.id === id);
  }

  setActiveTool(id: string): void {
    const tool = this.getTool(id);
    if (!tool) throw new Error(`outil inconnu : ${id}`);
    if (tool === this._activeTool) return;
    this._activeTool.deactivate?.(this.ctx);
    this._activeTool = tool;
    tool.activate?.(this.ctx);
    this.changed();
  }

  /** Modifie les options d'un outil (l'outil actif par défaut). */
  setToolOptions<O extends object>(patch: Partial<O>, id = this._activeTool.id): void {
    const tool = this.getTool(id);
    if (!tool) throw new Error(`outil inconnu : ${id}`);
    tool.options = { ...tool.options, ...patch };
    this.changed();
  }

  pointerDown(input: PointerInput): void {
    this._activeTool.onPointerDown(input, this.ctx);
  }

  pointerMove(input: PointerInput): void {
    this._activeTool.onPointerMove(input, this.ctx);
  }

  pointerUp(input: PointerInput): void {
    this._activeTool.onPointerUp(input, this.ctx);
  }

  /** Annule le geste en cours (Échap, pointeur perdu). */
  cancelGesture(): void {
    this._activeTool.cancel?.(this.ctx);
  }

  get gestureInProgress(): boolean {
    return this._activeTool.busy ?? false;
  }

  getOverlay(hover: Point | null): Overlay | null {
    return this._activeTool.getOverlay?.(hover) ?? null;
  }

  /** Annuler : pendant un trait, annule d'abord le trait en cours. */
  undo(): void {
    if (this.gestureInProgress) this.cancelGesture();
    else this.history.undo();
  }

  redo(): void {
    if (!this.gestureInProgress) this.history.redo();
  }

  private changed(): void {
    this._version++;
    this.events.emit('tools', undefined);
  }
}
