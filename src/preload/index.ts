import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import {
  IPC,
  type DiscardChoice,
  type DocumentState,
  type OpenedFile,
  type SaveDialogOptions,
} from './ipc';
import { MENU_COMMAND_CHANNEL, MENU_COMMANDS, type MenuCommand } from './menu-commands';

/**
 * API exposée au renderer (`window.epigimp`). Volontairement étroite : le renderer
 * n'accède ni à `fs` ni à `ipcRenderer`, et ne peut écrire que dans les fichiers
 * choisis ou ouverts par l'utilisateur.
 */
const api = {
  platform: process.platform,

  /** Abonne `listener` aux commandes du menu natif ; retourne le désabonnement. */
  onMenuCommand(listener: (command: MenuCommand) => void): () => void {
    const handler = (_event: IpcRendererEvent, command: unknown) => {
      if (MENU_COMMANDS.includes(command as MenuCommand)) listener(command as MenuCommand);
    };
    ipcRenderer.on(MENU_COMMAND_CHANNEL, handler);
    return () => ipcRenderer.removeListener(MENU_COMMAND_CHANNEL, handler);
  },

  /** Dialogue « Ouvrir » ; `null` si annulé. */
  openFile(): Promise<OpenedFile | null> {
    return ipcRenderer.invoke(IPC.open);
  },

  /**
   * Chemin d'un fichier glissé-déposé (`null` s'il ne vient pas du disque).
   * Autorise ensuite son enregistrement au même endroit.
   */
  async pathForDroppedFile(file: File): Promise<string | null> {
    const path = webUtils.getPathForFile(file);
    if (!path) return null;
    return (await ipcRenderer.invoke(IPC.grant, path)) ? path : null;
  },

  /** Dialogue « Enregistrer » ; renvoie le chemin choisi (extension ajoutée si besoin). */
  showSaveDialog(options: SaveDialogOptions): Promise<string | null> {
    return ipcRenderer.invoke(IPC.saveDialog, options);
  },

  /** Écrit `bytes` dans `path` (chemin obtenu par un dialogue ou une ouverture). */
  writeFile(path: string, bytes: Uint8Array): Promise<void> {
    return ipcRenderer.invoke(IPC.write, path, bytes);
  },

  /** « Enregistrer les modifications ? » : enregistrer, ne pas enregistrer ou annuler. */
  confirmDiscard(name: string): Promise<DiscardChoice> {
    return ipcRenderer.invoke(IPC.confirmDiscard, name);
  },

  showError(title: string, detail: string): Promise<void> {
    return ipcRenderer.invoke(IPC.showError, title, detail);
  },

  /** Signale au main si le document a des modifications non enregistrées. */
  setDocumentState(state: DocumentState): void {
    ipcRenderer.send(IPC.setDocumentState, state);
  },

  /** Ferme la fenêtre sans redemander confirmation. */
  closeWindow(): void {
    ipcRenderer.send(IPC.close);
  },
};

export type EpiGimpApi = typeof api;
export type { DiscardChoice, MenuCommand, OpenedFile, SaveDialogOptions };

contextBridge.exposeInMainWorld('epigimp', api);
