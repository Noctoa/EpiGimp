import { Editor, toHex, type ColorTarget, type Point } from '@core/index';
import { useCallback, useMemo } from 'react';
import { CanvasView } from './canvas/CanvasView';
import { createDemoDocument } from './demo';
import { BusyOverlay } from './dialogs/BusyOverlay';
import { ExportDialog } from './dialogs/ExportDialog';
import { useToolShortcuts } from './hooks/useEditor';
import { useEditorDocument, useFileCommands } from './hooks/useFiles';
import { useHistoryCommands } from './hooks/useHistory';
import { useLayerCommands } from './hooks/useLayers';
import { FileActions } from './io/FileActions';
import { LayersPanel } from './layers/LayersPanel';
import { ColorPanel } from './panels/ColorPanel';
import { HistoryPanel } from './panels/HistoryPanel';
import { StatusBar } from './panels/StatusBar';
import { ToolOptions } from './panels/ToolOptions';
import { Toolbox } from './panels/Toolbox';
import { createStore } from './utils/store';

export function App() {
  const editor = useMemo(() => new Editor(createDemoDocument()), []);
  const files = useMemo(() => new FileActions(editor), [editor]);
  // Valeurs qui changent à chaque mouvement : hors de l'état React de App,
  // sinon toute l'interface serait re-rendue en dessinant.
  const stores = useMemo(
    () => ({
      cursor: createStore<string | null>(null),
      zoom: createStore(1),
      colorTarget: createStore<ColorTarget>('foreground'),
    }),
    [],
  );
  // Re-rendu quand un fichier est ouvert : nouveau document, nouvel historique.
  const { doc, history } = useEditorDocument(editor);
  const isBusy = useCallback(() => files.isBusy, [files]);
  useHistoryCommands(editor, isBusy);
  useToolShortcuts(editor);
  useFileCommands(editor, files);
  useLayerCommands(editor, isBusy);

  const onCursorMove = (p: Point | null) =>
    stores.cursor.set(p ? `${Math.floor(p.x)}, ${Math.floor(p.y)} px` : null);

  return (
    <div className="app">
      <aside className="app__toolbox">
        <Toolbox editor={editor} colorTarget={stores.colorTarget} />
        <ToolOptions editor={editor} />
      </aside>
      <main className="app__canvas">
        <CanvasView editor={editor} onZoomChange={stores.zoom.set} onCursorMove={onCursorMove} />
      </main>
      <aside className="app__dock">
        <ColorPanel doc={doc} target={stores.colorTarget} />
        <LayersPanel editor={editor} doc={doc} />
        <HistoryPanel history={history} />
      </aside>
      <StatusBar doc={doc} cursor={stores.cursor} zoom={stores.zoom} />
      <ExportDialog files={files} background={() => toHex(editor.doc.background)} />
      <BusyOverlay files={files} />
    </div>
  );
}
