/** Commandes envoyées par le menu natif (main) au renderer. */
export const MENU_COMMANDS = [
  'undo',
  'redo',
  'open',
  'save',
  'save-as',
  'export',
  'export-as',
  /** Fermeture de la fenêtre demandée alors que le document est modifié. */
  'close',
  'layer-new',
  'layer-duplicate',
  'layer-delete',
  'layer-raise',
  'layer-lower',
  'layer-merge-down',
  'image-flatten',
] as const;

export type MenuCommand = (typeof MENU_COMMANDS)[number];

export const MENU_COMMAND_CHANNEL = 'menu-command';
