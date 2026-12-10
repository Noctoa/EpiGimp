import type { ImageDocument } from '../document/document';

/**
 * Action annulable (cf. docs/architecture.md §5).
 *
 * `apply` (faire / refaire) et `revert` (annuler) doivent être exactement inverses :
 * `apply` puis `revert` ramène le document à l'identique, au pixel près.
 */
export interface Command {
  /** Libellé affiché dans le panneau Historique. */
  readonly label: string;
  /** Mémoire retenue par la commande (octets), pour la limite de l'historique. */
  readonly byteSize: number;
  apply(doc: ImageDocument): void;
  revert(doc: ImageDocument): void;
  /**
   * Tente d'absorber `next`, qui vient d'être appliquée juste après celle-ci
   * (ex. glissement continu du curseur d'opacité). Retourne `true` si fusionné :
   * `next` n'est alors pas empilée.
   */
  merge?(next: Command): boolean;
}

/** Plusieurs commandes vues comme une seule étape (ex. « Fusionner vers le bas »). */
export class CompoundCommand implements Command {
  readonly byteSize: number;

  constructor(
    readonly label: string,
    private readonly commands: readonly Command[],
  ) {
    this.byteSize = commands.reduce((sum, c) => sum + c.byteSize, 0);
  }

  apply(doc: ImageDocument): void {
    for (const c of this.commands) c.apply(doc);
  }

  revert(doc: ImageDocument): void {
    for (let i = this.commands.length - 1; i >= 0; i--) this.commands[i]!.revert(doc);
  }
}
