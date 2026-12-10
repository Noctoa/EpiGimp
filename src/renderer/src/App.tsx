import type { Point } from '@core/index';
import { useMemo, useState } from 'react';
import { CanvasView } from './canvas/CanvasView';
import { createDemoDocument } from './demo';

export function App() {
  const doc = useMemo(() => createDemoDocument(), []);
  const [zoom, setZoom] = useState(1);
  const [cursor, setCursor] = useState<Point | null>(null);

  return (
    <div className="app">
      <CanvasView doc={doc} onZoomChange={setZoom} onCursorMove={setCursor} />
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
