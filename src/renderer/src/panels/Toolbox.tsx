import { fromHex, toHex, type Editor } from '@core/index';
import type { ReactNode } from 'react';
import { useDocColors, useEditorVersion } from '../hooks/useEditor';

const ICONS: Record<string, ReactNode> = {
  brush: (
    <path d="M14.5 3.5l6 6-8.5 8.5c-1 1-3 1-4 0l-2-2c-1-1-1-3 0-4zM6 16c-1.5 0-3 1.5-3 4 2.5 0 4-1.5 4-3" />
  ),
  pencil: <path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3" />,
  eraser: <path d="M8 20h12M5 15l9-9 5 5-8 8H8z M10 10l5 5" />,
};

function ToolIcon({ id }: { id: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      {ICONS[id] ?? <circle cx="12" cy="12" r="6" />}
    </svg>
  );
}

/** Boîte à outils : outils + couleurs premier plan / arrière-plan. */
export function Toolbox({ editor }: { editor: Editor }) {
  useEditorVersion(editor);
  const { doc } = editor;
  const { foreground, background } = useDocColors(doc);

  return (
    <section className="toolbox" aria-label="Boîte à outils">
      <div className="toolbox__tools" role="toolbar">
        {editor.tools.map((tool) => (
          <button
            key={tool.id}
            type="button"
            className="toolbox__tool"
            aria-pressed={editor.activeTool === tool}
            title={`${tool.label}${tool.shortcut ? ` (${tool.shortcut})` : ''}`}
            onClick={() => editor.setActiveTool(tool.id)}
          >
            <ToolIcon id={tool.id} />
          </button>
        ))}
      </div>

      <div className="colors">
        <label
          className="colors__swatch colors__swatch--bg"
          style={{ background: toHex(background) }}
          title="Couleur d'arrière-plan"
        >
          <input
            type="color"
            value={toHex(background)}
            onChange={(e) => {
              const c = fromHex(e.target.value);
              if (c) doc.setColors({ background: c });
            }}
          />
        </label>
        <label
          className="colors__swatch colors__swatch--fg"
          style={{ background: toHex(foreground) }}
          title="Couleur de premier plan"
        >
          <input
            type="color"
            value={toHex(foreground)}
            onChange={(e) => {
              const c = fromHex(e.target.value);
              if (c) doc.setColors({ foreground: c });
            }}
          />
        </label>
        <button
          type="button"
          className="colors__action colors__action--swap"
          title="Inverser les couleurs (X)"
          onClick={() => doc.swapColors()}
        >
          ⇄
        </button>
        <button
          type="button"
          className="colors__action colors__action--reset"
          title="Couleurs par défaut (D)"
          onClick={() => doc.resetColors()}
        >
          ◩
        </button>
      </div>
    </section>
  );
}
