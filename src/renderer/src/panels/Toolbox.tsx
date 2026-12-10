import { type ColorTarget, type Editor, type Rgba } from '@core/index';
import type { CSSProperties, ReactNode } from 'react';

const cssColor = (c: Rgba) => `rgba(${c.r}, ${c.g}, ${c.b}, ${c.a / 255})`;
import { useDocColors, useEditorVersion } from '../hooks/useEditor';
import { useStore, type Store } from '../utils/store';

const ICONS: Record<string, ReactNode> = {
  brush: (
    <path d="M14.5 3.5l6 6-8.5 8.5c-1 1-3 1-4 0l-2-2c-1-1-1-3 0-4zM6 16c-1.5 0-3 1.5-3 4 2.5 0 4-1.5 4-3" />
  ),
  pencil: <path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3" />,
  eraser: <path d="M8 20h12M5 15l9-9 5 5-8 8H8z M10 10l5 5" />,
  picker: <path d="M14 4l6 6-2 2-6-6zM12 8l-7 7-1 5 5-1 7-7M15 3l6 6" />,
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

export interface ToolboxProps {
  editor: Editor;
  /** Couleur éditée dans le panneau Couleur ; un clic sur un carré la sélectionne. */
  colorTarget: Store<ColorTarget>;
}

/** Boîte à outils : outils + couleurs premier plan / arrière-plan. */
export function Toolbox({ editor, colorTarget }: ToolboxProps) {
  useEditorVersion(editor);
  const { doc } = editor;
  const { foreground, background } = useDocColors(doc);
  const target = useStore(colorTarget);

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
        {(['background', 'foreground'] as const).map((t) => (
          <button
            key={t}
            type="button"
            className={`colors__swatch colors__swatch--${t === 'foreground' ? 'fg' : 'bg'}`}
            style={
              {
                '--swatch': cssColor(t === 'foreground' ? foreground : background),
              } as CSSProperties
            }
            aria-pressed={target === t}
            title={`${t === 'foreground' ? 'Couleur de premier plan' : "Couleur d'arrière-plan"} : modifier dans le panneau Couleur`}
            onClick={() => colorTarget.set(t)}
          />
        ))}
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
