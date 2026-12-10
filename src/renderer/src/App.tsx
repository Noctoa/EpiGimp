import { History, type Point } from '@core/index';
import { useMemo, useState } from 'react';
import { CanvasView } from './canvas/CanvasView';
import { createDemoDocument } from './demo';
import { useHistoryCommands } from './hooks/useHistory';
import { DevActions } from './panels/DevActions';
import { HistoryPanel } from './panels/HistoryPanel';

export function App() {
  const doc = useMemo(() => createDemoDocument(), []);
  const history = useMemo(() => new History(doc), [doc]);
  const [zoom, setZoom] = useState(1);
  const [cursor, setCursor] = useState<Point | null>(null);
  useHistoryCommands(history);

  return (
    <div className="app">
      <main className="app__canvas">
        <CanvasView doc={doc} onZoomChange={setZoom} onCursorMove={setCursor} />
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
