import type { Editor } from '@core/index';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { FileActions } from '../io/FileActions';

/** Re-rend le composant quand le document est remplacé ou enregistré. */
export function useEditorDocument(editor: Editor) {
  const subscribe = useCallback(
    (onChange: () => void) => editor.events.on('document', onChange),
    [editor],
  );
  useSyncExternalStore(subscribe, () => editor.docVersion);
  return { doc: editor.doc, history: editor.history, file: editor.file };
}

/**
 * Menu Fichier, glisser-déposer et titre de la fenêtre (« *photo.epg – EpiGimp »,
 * l'astérisque signalant des modifications non enregistrées, comme dans GIMP).
 */
export function useFileCommands(editor: Editor, files: FileActions): void {
  const { history, file } = useEditorDocument(editor);

  // Titre et état « modifié », transmis au main pour la confirmation à la fermeture.
  useEffect(() => {
    const update = () => {
      const dirty = editor.isDirty;
      document.title = `${dirty ? '*' : ''}${editor.file.name} – EpiGimp`;
      window.epigimp.setDocumentState({ dirty });
    };
    update();
    return history.events.on('change', update);
  }, [editor, history, file]);

  useEffect(() => {
    const offMenu = window.epigimp.onMenuCommand((command) => {
      switch (command) {
        case 'open':
          return void files.open();
        case 'save':
          return void files.save();
        case 'save-as':
          return void files.saveAs();
        case 'export':
          return void files.export();
        case 'export-as':
          return void files.exportAs();
        case 'close':
          return void files.close();
      }
    });

    // Sans ces gestionnaires, Chromium ouvrirait le fichier déposé à la place de l'app.
    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      const dropped = e.dataTransfer?.files[0];
      if (dropped) void files.openDropped(dropped);
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      offMenu();
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [files]);
}
