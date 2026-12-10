import type { ImageDocument } from '@core/index';
import { useStore, type Store } from '../utils/store';

export interface StatusBarProps {
  doc: ImageDocument;
  /** Position du curseur déjà formatée (« 12, 34 px »), ou `null` hors du canvas. */
  cursor: Store<string | null>;
  zoom: Store<number>;
}

function formatZoom(zoom: number): string {
  const pct = zoom * 100;
  return `${pct < 10 ? pct.toFixed(1) : Math.round(pct)} %`;
}

/** Barre d'état : seul ce composant se met à jour quand la souris bouge. */
export function StatusBar({ doc, cursor, zoom }: StatusBarProps) {
  const cursorLabel = useStore(cursor);
  const zoomValue = useStore(zoom);
  return (
    <footer className="status-bar">
      <span className="status-bar__cursor">{cursorLabel ?? '—'}</span>
      <span>{formatZoom(zoomValue)}</span>
      <span>
        {doc.width} × {doc.height}
      </span>
    </footer>
  );
}
