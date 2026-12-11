import { FORMAT_LABELS, isLossy, supportsAlpha } from '@core/index';
import { useEffect, useRef, useState } from 'react';
import { Slider } from '../components/Slider';
import type { ExportRequest, FileActions } from '../io/FileActions';
import { useStore } from '../utils/store';

/** Options d'export (qualité JPEG / WebP, compression PNG), après le choix du fichier. */
export function ExportDialog({
  files,
  background,
}: {
  files: FileActions;
  background: () => string;
}) {
  const request = useStore(files.exportRequest);
  // `key` : un nouvel état à chaque demande.
  return request ? (
    <ExportForm key={request.name} request={request} background={background()} />
  ) : null;
}

function ExportForm({ request, background }: { request: ExportRequest; background: string }) {
  const [options, setOptions] = useState(request.options);
  const ref = useRef<HTMLDialogElement>(null);
  const { format } = request;

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="dialog"
      // Échap ferme le dialogue : on le traite comme « Annuler ».
      onCancel={() => request.resolve(null)}
    >
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          request.resolve(options);
        }}
      >
        <h2 className="dialog__title">Exporter « {request.name} »</h2>
        <p className="dialog__meta">{FORMAT_LABELS[format]} — l'image est aplatie.</p>
        {isLossy(format) ? (
          <Slider
            label="Qualité"
            value={options.quality}
            min={0}
            max={100}
            onChange={(quality) => setOptions({ ...options, quality })}
          />
        ) : (
          <Slider
            label="Compression"
            value={options.compression}
            min={0}
            max={9}
            onChange={(compression) => setOptions({ ...options, compression })}
          />
        )}
        {!supportsAlpha(format) && (
          <p className="dialog__note">
            <span className="dialog__swatch" style={{ background }} />
            Les zones transparentes prendront la couleur d'arrière-plan ({background}).
          </p>
        )}
        <div className="dialog__actions">
          <button type="button" onClick={() => request.resolve(null)}>
            Annuler
          </button>
          <button type="submit" className="button--primary" autoFocus>
            Exporter
          </button>
        </div>
      </form>
    </dialog>
  );
}
