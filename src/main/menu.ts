import { app, BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron';
import { MENU_COMMAND_CHANNEL, type MenuCommand } from '../preload/menu-commands';

/** Envoie une commande à la fenêtre active. */
function send(command: MenuCommand) {
  return () => BrowserWindow.getFocusedWindow()?.webContents.send(MENU_COMMAND_CHANNEL, command);
}

/**
 * Menu natif de l'application. Remplace le menu par défaut d'Electron, dont
 * « Edit > Undo » capturait Ctrl+Z sans toucher à l'historique du document.
 * Sera complété par l'issue #10 (Image, Calque, Couleurs, Filtres…).
 */
export function installAppMenu(): void {
  const isMac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    {
      label: '&Fichier',
      submenu: [
        { label: 'Ouvrir…', accelerator: 'CmdOrCtrl+O', click: send('open') },
        { type: 'separator' },
        { label: 'Enregistrer', accelerator: 'CmdOrCtrl+S', click: send('save') },
        { label: 'Enregistrer sous…', accelerator: 'CmdOrCtrl+Shift+S', click: send('save-as') },
        { type: 'separator' },
        { label: 'Exporter', accelerator: 'CmdOrCtrl+E', click: send('export') },
        { label: 'Exporter sous…', accelerator: 'CmdOrCtrl+Shift+E', click: send('export-as') },
        { type: 'separator' },
        isMac ? { role: 'close', label: 'Fermer' } : { role: 'quit', label: 'Quitter' },
      ],
    },
    {
      label: '&Édition',
      submenu: [
        { id: 'undo', label: 'Annuler', accelerator: 'CmdOrCtrl+Z', click: send('undo') },
        { id: 'redo', label: 'Refaire', accelerator: 'CmdOrCtrl+Shift+Z', click: send('redo') },
      ],
    },
    {
      label: '&Image',
      submenu: [{ label: "Aplatir l'image", click: send('image-flatten') }],
    },
    {
      label: '&Calque',
      submenu: [
        { label: 'Nouveau calque', accelerator: 'CmdOrCtrl+Shift+N', click: send('layer-new') },
        {
          label: 'Dupliquer le calque',
          accelerator: 'CmdOrCtrl+Shift+D',
          click: send('layer-duplicate'),
        },
        { label: 'Supprimer le calque', click: send('layer-delete') },
        { type: 'separator' },
        { label: 'Monter le calque', click: send('layer-raise') },
        { label: 'Descendre le calque', click: send('layer-lower') },
        { type: 'separator' },
        { label: 'Fusionner vers le bas', click: send('layer-merge-down') },
      ],
    },
    {
      label: '&Affichage',
      submenu: [
        { role: 'togglefullscreen', label: 'Plein écran' },
        ...(app.isPackaged
          ? []
          : [
              { type: 'separator' as const },
              { role: 'reload' as const, label: 'Recharger' },
              { role: 'toggleDevTools' as const, label: 'Outils de développement' },
            ]),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
