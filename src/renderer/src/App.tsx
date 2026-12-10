import { Editor, type Point } from '@core/index';
import { useMemo, useState } from 'react';
import { CanvasView } from './canvas/CanvasView';
import { createDemoDocument } from './demo';
import { useToolShortcuts } from './hooks/useEditor';
import { useHistoryCommands } from './hooks/useHistory';
import { DevActions } from './panels/DevActions';
import { HistoryPanel } from './panels/HistoryPanel';
import { ToolOptions } from './panels/ToolOptions';
import { Toolbox } from './panels/Toolbox';

export function App() {
  const editor = useMemo(() => new Editor(createDemoDocument()), []);
  const { doc, history } = editor;
  const [zoom, setZoom] = useState(1);
  const [cursor, setCursor] = useState<Point | null>(null);
  useHistoryCommands(editor);
  useToolShortcuts(editor);

  return (
    <div className="app">
      <aside className="app__toolbox">
        <Toolbox editor={editor} />
        <ToolOptions editor={editor} />
      </aside>
      <main className="app__canvas">
        <CanvasView editor={editor} onZoomChange={setZoom} onCursorMove={setCursor} />
      </main>
      <aside className="app__dock">
        <HistoryPanel history={history} />
        <DevActions doc={doc} history={history} />
      </aside>
      <footer className="status-bar">
        <span className="status-bar__cursor">
          {cursor ? `${Math.floor(cursor.x)}, ${Math.floor(cursor.y)} px` : '—'}
        </span>
        <span>{formatZoom(zoom)}</span>
        <span>
          {doc.width} × {doc.height}
        </span>
      </footer>
    </div>
  );
}

function formatZoom(zoom: number): string {
  const pct = zoom * 100;
  return `${pct < 10 ? pct.toFixed(1) : Math.round(pct)} %`;
}
