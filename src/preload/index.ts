import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { MENU_COMMAND_CHANNEL, MENU_COMMANDS, type MenuCommand } from './menu-commands';

// API exposée au renderer. S'étoffera avec l'I/O fichiers (issue #8).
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
};

export type EpiGimpApi = typeof api;
export type { MenuCommand };

contextBridge.exposeInMainWorld('epigimp', api);
