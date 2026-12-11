import {
  FORMAT_LABELS,
  baseName,
  exportFormatFromPath,
  withExtension,
  type Editor,
  type ExportFormat,
} from '@core/index';
import { createStore, type Store } from '../utils/store';
import {
  DEFAULT_EXPORT_OPTIONS,
  decodeFile,
  encodeExportFile,
  encodeProjectFile,
  type ExportOptions,
} from './codecs';

/** Demande d'options d'export en attente d'une réponse du dialogue. */
export interface ExportRequest {
  format: ExportFormat;
  name: string;
  options: ExportOptions;
  resolve: (options: ExportOptions | null) => void;
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Actions du menu Fichier (cf. architecture §9) : ouvrir, enregistrer le projet,
 * exporter une image aplatie, confirmer avant de perdre des modifications.
 *
 * Comme dans GIMP, « Enregistrer » écrit toujours un projet `.epg` (sans perte),
 * « Exporter » écrit un PNG / JPEG / WebP et ne compte pas comme un enregistrement.
 */
export class FileActions {
  /** Libellé de l'opération en cours (« Enregistrement… »), `null` au repos. */
  readonly busy: Store<string | null> = createStore<string | null>(null);
  /** Dialogue d'options d'export à afficher. */
  readonly exportRequest: Store<ExportRequest | null> = createStore<ExportRequest | null>(null);
  /** Dernières options utilisées, par format (réutilisées par « Exporter »). */
  private readonly exportOptions = new Map<ExportFormat, ExportOptions>();

  constructor(private readonly editor: Editor) {}

  get isBusy(): boolean {
    return this.busy.get() !== null;
  }

  // --- Ouvrir ------------------------------------------------------------------

  /** Dialogue « Ouvrir ». */
  async open(): Promise<void> {
    if (this.isBusy || !(await this.confirmDiscard())) return;
    const file = await this.run(
      null,
      () => window.epigimp.openFile(),
      "Impossible d'ouvrir le fichier",
    );
    if (file) await this.load(file.name, file.bytes, file.path);
  }

  /** Fichier glissé-déposé dans la fenêtre. */
  async openDropped(file: File): Promise<void> {
    if (this.isBusy || !(await this.confirmDiscard())) return;
    const path = await window.epigimp.pathForDroppedFile(file);
    const bytes = new Uint8Array(await file.arrayBuffer());
    await this.load(file.name, bytes, path);
  }

  private async load(name: string, bytes: Uint8Array, path: string | null): Promise<void> {
    const { editor } = this;
    const colors = { foreground: editor.doc.foreground, background: editor.doc.background };
    const result = await this.run(
      `Ouverture de ${name}…`,
      () => decodeFile(name, bytes, colors),
      `Impossible d'ouvrir « ${name} »`,
    );
    if (!result) return;
    editor.setDocument(
      result.doc,
      result.format === 'epg'
        ? { name, projectPath: path }
        : // Image importée : « Exporter » la réécrit, « Enregistrer » crée un .epg.
          { name, exportPath: path },
    );
  }

  // --- Enregistrer -----------------------------------------------------------------

  /** Enregistre le projet ; renvoie `false` si annulé ou en échec. */
  async save(): Promise<boolean> {
    const path = this.editor.file.projectPath;
    return path ? this.saveTo(path) : this.saveAs();
  }

  async saveAs(): Promise<boolean> {
    if (this.isBusy) return false;
    const { file } = this.editor;
    const path = await window.epigimp.showSaveDialog({
      kind: 'project',
      defaultPath: file.projectPath ?? withExtension(file.exportPath ?? file.name, 'epg'),
    });
    return path ? this.saveTo(path) : false;
  }

  private async saveTo(path: string): Promise<boolean> {
    if (this.isBusy) return false;
    const { editor } = this;
    const name = baseName(path);
    const ok = await this.run(
      `Enregistrement de ${name}…`,
      async () => {
        await window.epigimp.writeFile(path, await encodeProjectFile(editor.doc));
        return true;
      },
      `Impossible d'enregistrer « ${name} »`,
    );
    if (!ok) return false;
    editor.setFile({ name, projectPath: path }, { clean: true });
    return true;
  }

  // --- Exporter ----------------------------------------------------------------------

  /** Réexporte vers le dernier fichier exporté (ou importé), sans dialogue. */
  async export(): Promise<void> {
    const path = this.editor.file.exportPath;
    const format = path && exportFormatFromPath(path);
    if (!path || !format) return this.exportAs();
    await this.exportTo(path, format, this.exportOptions.get(format) ?? DEFAULT_EXPORT_OPTIONS);
  }

  async exportAs(): Promise<void> {
    if (this.isBusy) return;
    const { file } = this.editor;
    const path = await window.epigimp.showSaveDialog({
      kind: 'export',
      defaultPath: file.exportPath ?? withExtension(file.name, 'png'),
    });
    const format = path && exportFormatFromPath(path);
    if (!path || !format) return;
    const options = await this.askExportOptions(format, baseName(path));
    if (options) await this.exportTo(path, format, options);
  }

  private askExportOptions(format: ExportFormat, name: string): Promise<ExportOptions | null> {
    return new Promise((resolve) => {
      this.exportRequest.set({
        format,
        name,
        options: this.exportOptions.get(format) ?? DEFAULT_EXPORT_OPTIONS,
        resolve: (options) => {
          this.exportRequest.set(null);
          resolve(options);
        },
      });
    });
  }

  private async exportTo(
    path: string,
    format: ExportFormat,
    options: ExportOptions,
  ): Promise<void> {
    if (this.isBusy) return;
    const name = baseName(path);
    const ok = await this.run(
      `Export de ${name}…`,
      async () => {
        await window.epigimp.writeFile(
          path,
          await encodeExportFile(this.editor.doc, format, options),
        );
        return true;
      },
      `Impossible d'exporter « ${name} » (${FORMAT_LABELS[format]})`,
    );
    if (!ok) return;
    this.exportOptions.set(format, options);
    this.editor.setFile({ exportPath: path });
  }

  // --- Fermer --------------------------------------------------------------------------

  /**
   * Avant de perdre le document : s'il est modifié, propose de l'enregistrer.
   * Renvoie `true` si l'on peut continuer.
   */
  async confirmDiscard(): Promise<boolean> {
    if (!this.editor.isDirty) return true;
    const choice = await window.epigimp.confirmDiscard(this.editor.file.name);
    if (choice === 'save') return this.save();
    return choice === 'discard';
  }

  /** Fermeture de la fenêtre demandée par le main (document modifié). */
  async close(): Promise<void> {
    if (this.isBusy) return;
    if (await this.confirmDiscard()) window.epigimp.closeWindow();
  }

  // ---------------------------------------------------------------------------------------

  /**
   * Exécute `task` en affichant `label` (interface bloquée pendant ce temps) ;
   * en cas d'erreur, l'affiche et renvoie `null`.
   */
  private async run<T>(
    label: string | null,
    task: () => Promise<T>,
    errorTitle: string,
  ): Promise<T | null> {
    if (label) this.busy.set(label);
    try {
      return await task();
    } catch (err) {
      console.error(err);
      await window.epigimp.showError(errorTitle, errorMessage(err));
      return null;
    } finally {
      if (label) this.busy.set(null);
    }
  }
}
