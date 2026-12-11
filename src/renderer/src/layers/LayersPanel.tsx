import {
  SetLayerPropsCommand,
  moveLayerCommand,
  type Editor,
  type ImageDocument,
  type Layer,
} from '@core/index';
import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Slider } from '../components/Slider';
import { useLayers } from '../hooks/useLayers';
import { LayerThumbnail } from './LayerThumbnail';
import { canRunLayerAction, runLayerAction, type LayerAction } from './layer-actions';

/** Type MIME du glisser-déposer interne (distinct des fichiers déposés depuis le système). */
const DRAG_TYPE = 'application/x-epigimp-layer';

const ICONS = {
  eye: (
    <>
      <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  lock: (
    <>
      <rect x="6" y="11" width="12" height="9" rx="1.5" />
      <path d="M9 11V8a3 3 0 0 1 6 0v3" />
    </>
  ),
  'layer-new': <path d="M12 5v14M5 12h14" />,
  'layer-duplicate': (
    <>
      <rect x="8" y="8" width="12" height="12" rx="1.5" />
      <path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8" />
    </>
  ),
  'layer-raise': <path d="M12 19V5M6 11l6-6 6 6" />,
  'layer-lower': <path d="M12 5v14M6 13l6 6 6-6" />,
  'layer-merge-down': <path d="M12 4v10M7 9l5 5 5-5M5 20h14" />,
  'layer-delete': <path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13" />,
} satisfies Record<string, ReactNode>;

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
}

const FOOTER_ACTIONS: { action: LayerAction; label: string }[] = [
  { action: 'layer-new', label: 'Nouveau calque (Ctrl+Maj+N)' },
  { action: 'layer-duplicate', label: 'Dupliquer le calque (Ctrl+Maj+D)' },
  { action: 'layer-raise', label: 'Monter le calque' },
  { action: 'layer-lower', label: 'Descendre le calque' },
  { action: 'layer-merge-down', label: 'Fusionner vers le bas' },
  { action: 'layer-delete', label: 'Supprimer le calque' },
];

/** Où le calque glissé sera posé : au-dessus ou en dessous de la ligne survolée. */
type DropTarget = { index: number; above: boolean } | null;

/**
 * Panneau des couches : liste du haut vers le bas (vignette, visibilité, nom), couche
 * active surlignée, opacité et verrou de l'alpha de la couche active, actions en bas.
 * Toutes les modifications passent par l'historique ; changer de couche active non
 * (comme dans GIMP).
 */
export function LayersPanel({ editor, doc }: { editor: Editor; doc: ImageDocument }) {
  const { layers, activeLayerId } = useLayers(doc);
  const active = doc.activeLayer;
  const [dragged, setDragged] = useState<number | null>(null);
  const [drop, setDrop] = useState<DropTarget>(null);
  // Un glissement du curseur d'opacité = une seule étape d'historique.
  const opacityGesture = useRef(0);

  const execute = (cmd: ConstructorParameters<typeof SetLayerPropsCommand>) =>
    editor.history.execute(new SetLayerPropsCommand(...cmd));

  const onDragOver = (e: DragEvent, index: number) => {
    if (dragged === null || !e.dataTransfer.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    const r = e.currentTarget.getBoundingClientRect();
    const above = e.clientY < r.top + r.height / 2;
    if (drop?.index !== index || drop.above !== above) setDrop({ index, above });
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (dragged !== null && drop) {
      const layer = doc.layers[dragged];
      // Index d'insertion dans la pile, puis correction du retrait de la couche déplacée.
      const slot = drop.above ? drop.index + 1 : drop.index;
      const to = dragged < slot ? slot - 1 : slot;
      const cmd = layer && moveLayerCommand(doc, layer.id, to);
      if (cmd) editor.history.execute(cmd);
    }
    setDragged(null);
    setDrop(null);
  };

  // Affichage du haut vers le bas : la dernière couche de la pile en premier.
  const rows = layers.map((layer, index) => ({ layer, index })).reverse();

  return (
    <section className="panel layers-panel">
      <header className="panel__header">
        <h2>Calques</h2>
        <span className="panel__meta">{layers.length}</span>
      </header>

      <div
        className="layers-panel__options"
        onPointerDown={() => opacityGesture.current++}
        onKeyDown={() => opacityGesture.current++}
      >
        <Slider
          label="Opacité"
          value={Math.round((active?.opacity ?? 1) * 100)}
          min={0}
          max={100}
          unit=" %"
          onChange={(v) => {
            if (!active) return;
            execute([
              active.id,
              { opacity: v / 100 },
              `opacity-${active.id}-${opacityGesture.current}`,
            ]);
          }}
        />
        <label className="option option--check">
          <input
            type="checkbox"
            disabled={!active}
            checked={active?.lockAlpha ?? false}
            onChange={(e) => active && execute([active.id, { lockAlpha: e.target.checked }])}
          />
          Verrouiller l'alpha
        </label>
      </div>

      <ol
        className="layer-list"
        onDragLeave={(e) => {
          // Passer d'une ligne à l'autre déclenche aussi `dragleave` : on l'ignore.
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(null);
        }}
      >
        {rows.map(({ layer, index }) => (
          <LayerRow
            key={layer.id}
            doc={doc}
            layer={layer}
            active={layer.id === activeLayerId}
            dropHint={drop?.index === index ? (drop.above ? 'above' : 'below') : null}
            onSelect={() => doc.setActiveLayer(layer.id)}
            onToggleVisible={() => execute([layer.id, { visible: !layer.visible }])}
            onRename={(name) => execute([layer.id, { name }])}
            onDragStart={(e) => {
              e.dataTransfer.setData(DRAG_TYPE, String(layer.id));
              e.dataTransfer.effectAllowed = 'move';
              setDragged(index);
            }}
            onDragEnd={() => {
              setDragged(null);
              setDrop(null);
            }}
            onDragOver={(e) => onDragOver(e, index)}
            onDrop={onDrop}
          />
        ))}
      </ol>

      <footer className="panel__footer layers-panel__actions">
        {FOOTER_ACTIONS.map(({ action, label }) => (
          <button
            key={action}
            type="button"
            className="icon-button"
            title={label}
            aria-label={label}
            disabled={!canRunLayerAction(editor, action)}
            onClick={() => runLayerAction(editor, action)}
          >
            <Icon name={action as keyof typeof ICONS} />
          </button>
        ))}
      </footer>
    </section>
  );
}

interface LayerRowProps {
  doc: ImageDocument;
  layer: Layer;
  active: boolean;
  dropHint: 'above' | 'below' | null;
  onSelect: () => void;
  onToggleVisible: () => void;
  onRename: (name: string) => void;
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
  onDragOver: (e: DragEvent) => void;
  onDrop: (e: DragEvent) => void;
}

function LayerRow({
  doc,
  layer,
  active,
  dropHint,
  onSelect,
  onToggleVisible,
  onRename,
  ...drag
}: LayerRowProps) {
  const [editing, setEditing] = useState(false);

  return (
    <li
      className="layer-row"
      aria-current={active ? 'true' : undefined}
      data-drop={dropHint ?? undefined}
      data-hidden={layer.visible ? undefined : ''}
      draggable={!editing}
      onPointerDown={onSelect}
      onDragStart={drag.onDragStart}
      onDragEnd={drag.onDragEnd}
      onDragOver={drag.onDragOver}
      onDrop={drag.onDrop}
    >
      <button
        type="button"
        className="layer-row__eye"
        aria-pressed={layer.visible}
        title={layer.visible ? 'Masquer le calque' : 'Afficher le calque'}
        aria-label={layer.visible ? 'Masquer le calque' : 'Afficher le calque'}
        // Ne change pas la couche active (comme dans GIMP).
        onPointerDown={(e) => e.stopPropagation()}
        onClick={onToggleVisible}
      >
        {layer.visible && <Icon name="eye" />}
      </button>
      <LayerThumbnail doc={doc} layer={layer} />
      {editing ? (
        <input
          className="layer-row__rename"
          defaultValue={layer.name}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => {
            const name = e.currentTarget.value.trim();
            if (name && name !== layer.name) onRename(name);
            setEditing(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              e.currentTarget.value = layer.name;
              e.currentTarget.blur();
            }
          }}
        />
      ) : (
        <span className="layer-row__name" title={layer.name} onDoubleClick={() => setEditing(true)}>
          {layer.name}
        </span>
      )}
      {layer.lockAlpha && (
        <span className="layer-row__badge" title="Alpha verrouillé">
          <Icon name="lock" />
        </span>
      )}
    </li>
  );
}
