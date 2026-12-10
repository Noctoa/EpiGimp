import type { History } from '@core/index';
import { useEffect, useRef } from 'react';
import { useHistoryVersion } from '../hooks/useHistory';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
}

/**
 * Liste des étapes : la première ligne est l'état d'origine, l'étape courante est
 * surlignée, les étapes annulées (refaisables) sont grisées. Un clic y revient.
 */
export function HistoryPanel({ history }: { history: History }) {
  useHistoryVersion(history);
  const listRef = useRef<HTMLOListElement>(null);
  const { entries, position } = history;

  // Garde l'étape courante visible.
  useEffect(() => {
    listRef.current?.querySelector('[aria-current="step"]')?.scrollIntoView({ block: 'nearest' });
  }, [position, entries.length]);

  const rows = [{ label: "État d'origine", byteSize: 0 }, ...entries];

  return (
    <section className="panel history-panel">
      <header className="panel__header">
        <h2>Historique</h2>
        <span className="panel__meta" title="Mémoire utilisée par l'historique">
          {formatBytes(history.byteSize)}
        </span>
      </header>
      <ol ref={listRef} className="history-list">
        {rows.map((entry, i) => (
          <li key={i}>
            <button
              type="button"
              className="history-list__item"
              data-undone={i > position || undefined}
              aria-current={i === position ? 'step' : undefined}
              onClick={() => history.goTo(i)}
            >
              {entry.label}
            </button>
          </li>
        ))}
      </ol>
      <footer className="panel__footer">
        <button type="button" disabled={!history.canUndo} onClick={() => history.undo()}>
          Annuler
        </button>
        <button type="button" disabled={!history.canRedo} onClick={() => history.redo()}>
          Refaire
        </button>
      </footer>
    </section>
  );
}
