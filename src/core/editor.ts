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
  /** Document remplacé (ouverture de fichier) ou fichier associé modifié (enregistrement). */
  document: void;
}

/** Fichier associé au document ouvert. */
export interface DocumentFile {
  /** Nom affiché dans le titre (« Sans titre », « photo.png »…). */
  name: string;
  /** Projet `.epg` où enregistrer ; `null` = « Enregistrer » demande un chemin. */
  projectPath: string | null;
  /** Dernier fichier importé ou exporté (proposé par « Exporter »). */
  exportPath: string | null;
}

export const UNTITLED = 'Sans titre';

/**
 * État applicatif autour d'un document : historique, outils, outil actif
 * (cf. architecture §8). Point d'entrée unique pour l'interface.
 */
export class Editor {
  readonly events = new Emitter<EditorEvents>();
  readonly tools: readonly Tool[];
  private _doc: ImageDocument;
  private _history: History;
  private _file: DocumentFile;
  private readonly historyOptions: HistoryOptions | undefined;
  private _activeTool: Tool;
  private _version = 0;
  private _docVersion = 0;
  /** Zoom courant de la vue, transmis aux outils. */
  zoom = 1;

  constructor(
    doc: ImageDocument,
    options: { history?: HistoryOptions; tools?: Tool[]; file?: Partial<DocumentFile> } = {},
  ) {
    this._doc = doc;
    this.historyOptions = options.history;
    this._history = new History(doc, options.history);
    this._file = { name: UNTITLED, projectPath: null, exportPath: null, ...options.file };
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

  get doc(): ImageDocument {
    return this._doc;
  }

  get history(): History {
    return this._history;
  }

  get file(): DocumentFile {
    return this._file;
  }

  /** Incrémenté à chaque événement `document`. */
  get docVersion(): number {
    return this._docVersion;
  }

  /** Modifications non enregistrées dans le projet `.epg`. */
  get isDirty(): boolean {
    return !this._history.isClean;
  }

  /**
   * Remplace le document (ouverture de fichier) : le geste en cours est annulé
   * et l'historique repart de zéro.
   */
  setDocument(doc: ImageDocument, file: Partial<DocumentFile> = {}): void {
    if (this.gestureInProgress) this.cancelGesture();
    this._doc = doc;
    this._history = new History(doc, this.historyOptions);
    this._file = { name: UNTITLED, projectPath: null, exportPath: null, ...file };
    this.documentChanged();
  }

  /**
   * Met à jour le fichier associé après un enregistrement ou un export.
   * `clean` marque l'état courant comme enregistré (projet `.epg` uniquement).
   */
  setFile(file: Partial<DocumentFile>, options: { clean?: boolean } = {}): void {
    this._file = { ...this._file, ...file };
    if (options.clean) this._history.markClean();
    this.documentChanged();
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

  private documentChanged(): void {
    this._docVersion++;
    this.events.emit('document', undefined);
  }

  private changed(): void {
    this._version++;
    this.events.emit('tools', undefined);
  }
}
