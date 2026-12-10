/** Commandes envoyées par le menu natif (main) au renderer. */
export const MENU_COMMANDS = ['undo', 'redo'] as const;

export type MenuCommand = (typeof MENU_COMMANDS)[number];

export const MENU_COMMAND_CHANNEL = 'menu-command';
