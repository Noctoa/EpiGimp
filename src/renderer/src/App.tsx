import { Editor, type Point } from '@core/index';
import { useMemo } from 'react';
import { CanvasView } from './canvas/CanvasView';
import { createDemoDocument } from './demo';
import { useToolShortcuts } from './hooks/useEditor';
import { useHistoryCommands } from './hooks/useHistory';
import { DevActions } from './panels/DevActions';
import { HistoryPanel } from './panels/HistoryPanel';
import { StatusBar } from './panels/StatusBar';
import { ToolOptions } from './panels/ToolOptions';
import { Toolbox } from './panels/Toolbox';
import { createStore } from './utils/store';

export function App() {
  const editor = useMemo(() => new Editor(createDemoDocument()), []);
  // Valeurs qui changent à chaque mouvement : hors de l'état React de App,
  // sinon toute l'interface serait re-rendue en dessinant.
  const stores = useMemo(
    () => ({ cursor: createStore<string | null>(null), zoom: createStore(1) }),
    [],
  );
  const { doc, history } = editor;
  useHistoryCommands(editor);
  useToolShortcuts(editor);

  const onCursorMove = (p: Point | null) =>
    stores.cursor.set(p ? `${Math.floor(p.x)}, ${Math.floor(p.y)} px` : null);

  return (
    <div className="app">
      <aside className="app__toolbox">
        <Toolbox editor={editor} />
        <ToolOptions editor={editor} />
      </aside>
      <main className="app__canvas">
        <CanvasView editor={editor} onZoomChange={stores.zoom.set} onCursorMove={onCursorMove} />
      </main>
      <aside className="app__dock">
        <HistoryPanel history={history} />
        <DevActions doc={doc} history={history} />
      </aside>
      <StatusBar doc={doc} cursor={stores.cursor} zoom={stores.zoom} />
    </div>
  );
}
