import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, extname, resolve } from 'node:path';
import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import {
  EXPORT_FILTERS,
  OPEN_FILTERS,
  PROJECT_FILTERS,
  exportFormatFromPath,
  formatFromPath,
} from '@core/io/formats';
import {
  IPC,
  type DiscardChoice,
  type DocumentState,
  type OpenedFile,
  type SaveDialogOptions,
} from '../preload/ipc';
import { MENU_COMMAND_CHANNEL, type MenuCommand } from '../preload/menu-commands';

/** Taille maximale d'un fichier ouvert (au-delà, c'est sûrement une erreur). */
const MAX_FILE_BYTES = 2 * 1024 ** 3;

/**
 * Chemins que le renderer a le droit d'écrire : ceux choisis dans un dialogue
 * ou ouverts par l'utilisateur. Le renderer ne peut pas écrire ailleurs.
 */
const writable = new Set<string>();
const allow = (path: string) => writable.add(resolve(path));

/** État de chaque fenêtre, pour la confirmation à la fermeture. */
const dirtyWindows = new WeakSet<BrowserWindow>();
const closingWindows = new WeakSet<BrowserWindow>();

const windowOf = (e: IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender);

async function readOpened(path: string): Promise<OpenedFile> {
  const info = await stat(path);
  if (!info.isFile()) throw new Error(`${path} n'est pas un fichier`);
  if (info.size > MAX_FILE_BYTES) throw new Error('fichier trop volumineux');
  const bytes = new Uint8Array(await readFile(path));
  allow(path);
  return { path, name: basename(path), bytes };
}

/** Ajoute l'extension par défaut si l'utilisateur n'en a pas tapé de valide. */
function ensureExtension({ kind }: SaveDialogOptions, path: string): string {
  if (kind === 'project') return extname(path).toLowerCase() === '.epg' ? path : `${path}.epg`;
  return exportFormatFromPath(path) ? path : `${path}.png`;
}

export function registerFileHandlers(): void {
  ipcMain.handle(IPC.open, async (e): Promise<OpenedFile | null> => {
    const win = windowOf(e);
    const options = { properties: ['openFile' as const], filters: OPEN_FILTERS };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    const path = result.filePaths[0];
    return result.canceled || !path ? null : readOpened(path);
  });

  // Fichier glissé-déposé : le renderer a déjà les octets, on autorise juste
  // l'enregistrement à son emplacement s'il s'agit bien d'un fichier image.
  ipcMain.handle(IPC.grant, async (_e, path: unknown) => {
    if (typeof path !== 'string' || !formatFromPath(path)) return false;
    const info = await stat(path).catch(() => null);
    if (!info?.isFile()) return false;
    allow(path);
    return true;
  });

  ipcMain.handle(IPC.saveDialog, async (e, options: SaveDialogOptions): Promise<string | null> => {
    const win = windowOf(e);
    const dialogOptions = {
      title: options.kind === 'project' ? 'Enregistrer le projet' : "Exporter l'image",
      defaultPath: options.defaultPath,
      filters: options.kind === 'project' ? PROJECT_FILTERS : EXPORT_FILTERS,
      properties: ['showOverwriteConfirmation' as const, 'createDirectory' as const],
    };
    const result = win
      ? await dialog.showSaveDialog(win, dialogOptions)
      : await dialog.showSaveDialog(dialogOptions);
    if (result.canceled || !result.filePath) return null;
    const path = ensureExtension(options, result.filePath);
    allow(path);
    return path;
  });

  ipcMain.handle(IPC.write, async (_e, path: unknown, bytes: unknown) => {
    if (typeof path !== 'string' || !(bytes instanceof Uint8Array)) {
      throw new TypeError('arguments invalides');
    }
    if (!writable.has(resolve(path))) throw new Error(`écriture non autorisée : ${path}`);
    // Écriture dans un fichier temporaire puis renommage : un plantage pendant
    // l'enregistrement ne détruit pas le fichier existant.
    const tmp = `${path}.${process.pid}.tmp`;
    try {
      await writeFile(tmp, bytes);
      await rename(tmp, path);
    } catch (err) {
      await rm(tmp, { force: true });
      throw err;
    }
  });

  ipcMain.handle(IPC.confirmDiscard, async (e, name: unknown): Promise<DiscardChoice> => {
    const win = windowOf(e);
    const options = {
      type: 'warning' as const,
      message: `Enregistrer les modifications de « ${String(name)} » ?`,
      detail: 'Les modifications non enregistrées seront perdues.',
      buttons: ['Enregistrer', 'Ne pas enregistrer', 'Annuler'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    };
    const { response } = win
      ? await dialog.showMessageBox(win, options)
      : await dialog.showMessageBox(options);
    return (['save', 'discard', 'cancel'] as const)[response] ?? 'cancel';
  });

  ipcMain.handle(IPC.showError, async (e, title: unknown, detail: unknown) => {
    const win = windowOf(e);
    const options = {
      type: 'error' as const,
      message: String(title),
      detail: String(detail),
      buttons: ['OK'],
    };
    if (win) await dialog.showMessageBox(win, options);
    else await dialog.showMessageBox(options);
  });

  ipcMain.on(IPC.setDocumentState, (e, state: DocumentState) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win) return;
    if (state.dirty) dirtyWindows.add(win);
    else dirtyWindows.delete(win);
    win.setDocumentEdited(state.dirty); // point dans le bouton de fermeture (macOS)
  });

  ipcMain.on(IPC.close, (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win) return;
    closingWindows.add(win);
    win.close();
  });
}

/**
 * Fermeture d'une fenêtre avec des modifications : on la bloque et on laisse le
 * renderer demander confirmation (et enregistrer) ; il rappelle `IPC.close` ensuite.
 */
export function guardWindowClose(win: BrowserWindow): void {
  win.on('close', (event) => {
    if (closingWindows.has(win) || !dirtyWindows.has(win)) return;
    event.preventDefault();
    const command: MenuCommand = 'close';
    win.webContents.send(MENU_COMMAND_CHANNEL, command);
  });
}
