import type { FileActions } from '../io/FileActions';
import { useStore } from '../utils/store';

/** Voile qui bloque l'interface pendant une ouverture ou un enregistrement. */
export function BusyOverlay({ files }: { files: FileActions }) {
  const label = useStore(files.busy);
  if (!label) return null;
  return (
    <div className="busy-overlay" role="status" aria-live="polite">
      <div className="busy-overlay__box">
        <span className="busy-overlay__spinner" aria-hidden />
        {label}
      </div>
    </div>
  );
}
