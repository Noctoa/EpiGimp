/** Canaux IPC et types partagés entre main et preload (I/O fichiers, fenêtre). */

export const IPC = {
  open: 'file:open',
  grant: 'file:grant',
  saveDialog: 'file:save-dialog',
  write: 'file:write',
  confirmDiscard: 'dialog:confirm-discard',
  showError: 'dialog:error',
  setDocumentState: 'window:document-state',
  close: 'window:close',
} as const;

/** Fichier lu depuis le disque. */
export interface OpenedFile {
  path: string;
  name: string;
  bytes: Uint8Array;
}

/** `project` : `.epg` ; `export` : PNG, JPEG ou WebP. */
export type SaveKind = 'project' | 'export';

export interface SaveDialogOptions {
  kind: SaveKind;
  /** Chemin ou nom proposé. */
  defaultPath: string;
}

export type DiscardChoice = 'save' | 'discard' | 'cancel';

export interface DocumentState {
  /** Modifications non enregistrées : la fermeture demandera confirmation. */
  dirty: boolean;
}
