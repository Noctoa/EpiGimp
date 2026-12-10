import type { ImageDocument } from '../document/document';
import { Emitter } from '../events';
import type { Command } from './command';

export interface HistoryOptions {
  /** Nombre maximal d'étapes conservées (100 par défaut). */
  maxSteps?: number;
  /** Mémoire maximale retenue par les commandes, en octets (512 Mo par défaut). */
  maxBytes?: number;
}

export interface HistoryEntry {
  readonly label: string;
  readonly byteSize: number;
}

export interface HistoryEvents {
  change: void;
}

export const DEFAULT_MAX_STEPS = 100;
export const DEFAULT_MAX_BYTES = 512 * 1024 * 1024;

/**
 * Pile d'annulation. `entries[0..position)` sont appliquées, `entries[position..]`
 * peuvent être refaites. `position = 0` correspond à l'état d'origine
 * (ou au plus ancien état conservé si la limite a supprimé des étapes).
 */
export class History {
  readonly events = new Emitter<HistoryEvents>();
  private readonly commands: Command[] = [];
  private _position = 0;
  /** Position de la dernière sauvegarde ; `null` si elle n'est plus atteignable. */
  private cleanPosition: number | null = 0;
  private _byteSize = 0;
  private busy = false;
  /** Incrémenté à chaque changement : permet à l'UI de savoir quand relire. */
  private _version = 0;
  readonly maxSteps: number;
  readonly maxBytes: number;

  constructor(
    private readonly doc: ImageDocument,
    options: HistoryOptions = {},
  ) {
    this.maxSteps = Math.max(1, options.maxSteps ?? DEFAULT_MAX_STEPS);
    this.maxBytes = Math.max(0, options.maxBytes ?? DEFAULT_MAX_BYTES);
  }

  get version(): number {
    return this._version;
  }

  /** Nombre d'étapes actuellement appliquées. */
  get position(): number {
    return this._position;
  }

  get entries(): readonly HistoryEntry[] {
    return this.commands;
  }

  get byteSize(): number {
    return this._byteSize;
  }

  get canUndo(): boolean {
    return this._position > 0;
  }

  get canRedo(): boolean {
    return this._position < this.commands.length;
  }

  /** Vrai si le document est dans l'état de la dernière sauvegarde. */
  get isClean(): boolean {
    return this.cleanPosition === this._position;
  }

  /** À appeler après une sauvegarde réussie. */
  markClean(): void {
    this.cleanPosition = this._position;
    this.changed();
  }

  /** Applique `command` puis l'empile. */
  execute(command: Command): void {
    this.guard(() => command.apply(this.doc));
    this.record(command);
  }

  /** Empile une commande **déjà appliquée** (trait terminé, filtre…). */
  push(command: Command): void {
    this.guard(() => undefined);
    this.record(command);
  }

  undo(): boolean {
    if (!this.canUndo) return false;
    this.guard(() => this.commands[this._position - 1]!.revert(this.doc));
    this._position--;
    this.changed();
    return true;
  }

  redo(): boolean {
    if (!this.canRedo) return false;
    this.guard(() => this.commands[this._position]!.apply(this.doc));
    this._position++;
    this.changed();
    return true;
  }

  /** Annule ou refait jusqu'à avoir exactement `position` étapes appliquées. */
  goTo(position: number): void {
    if (!Number.isInteger(position) || position < 0 || position > this.commands.length) {
      throw new RangeError(`position d'historique invalide : ${position}`);
    }
    if (position === this._position) return;
    this.guard(() => {
      while (this._position > position) this.commands[--this._position]!.revert(this.doc);
      while (this._position < position) this.commands[this._position++]!.apply(this.doc);
    });
    this.changed();
  }

  /** Oublie tout l'historique (nouveau document, ouverture de fichier). */
  clear(): void {
    this.commands.length = 0;
    this._position = 0;
    this._byteSize = 0;
    this.cleanPosition = 0;
    this.changed();
  }

  private record(command: Command): void {
    // Une nouvelle action supprime la branche « refaire ».
    if (this.canRedo) {
      for (const dropped of this.commands.splice(this._position))
        this._byteSize -= dropped.byteSize;
      if (this.cleanPosition !== null && this.cleanPosition > this._position) {
        this.cleanPosition = null;
      }
    }

    const last = this.commands[this._position - 1];
    // On ne fusionne pas par-dessus l'état sauvegardé, sinon « modifié » serait faux.
    if (last?.merge && this.cleanPosition !== this._position) {
      const before = last.byteSize;
      if (last.merge(command)) {
        this._byteSize += last.byteSize - before;
        this.changed();
        return;
      }
    }

    this.commands.push(command);
    this._position++;
    this._byteSize += command.byteSize;
    this.trim();
    this.changed();
  }

  /** Supprime les plus anciennes étapes ; la dernière est toujours conservée. */
  private trim(): void {
    let dropped = 0;
    while (
      this.commands.length > 1 &&
      (this.commands.length > this.maxSteps || this._byteSize > this.maxBytes)
    ) {
      this._byteSize -= this.commands.shift()!.byteSize;
      dropped++;
    }
    if (dropped === 0) return;
    this._position -= dropped;
    if (this.cleanPosition !== null) {
      this.cleanPosition -= dropped;
      if (this.cleanPosition < 0) this.cleanPosition = null;
    }
  }

  private guard(fn: () => void): void {
    if (this.busy) throw new Error("historique déjà en cours d'utilisation (appel réentrant)");
    this.busy = true;
    try {
      fn();
    } finally {
      this.busy = false;
    }
  }

  private changed(): void {
    this._version++;
    this.events.emit('change', undefined);
  }
}
