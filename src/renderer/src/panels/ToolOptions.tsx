import { MAX_BRUSH_SIZE, MIN_BRUSH_SIZE, type Editor, type PaintOptions } from '@core/index';
import { useEditorVersion } from '../hooks/useEditor';

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  onChange: (value: number) => void;
}

function Slider({ label, value, min, max, unit = '', onChange }: SliderProps) {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v)));
  return (
    <label className="option">
      <span className="option__label">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(clamp(Number(e.target.value)))}
      />
      <span className="option__value">
        <input
          type="number"
          min={min}
          max={max}
          value={value}
          onChange={(e) => {
            if (e.target.value !== '') onChange(clamp(Number(e.target.value)));
          }}
        />
        {unit}
      </span>
    </label>
  );
}

/** Options de l'outil actif. */
export function ToolOptions({ editor }: { editor: Editor }) {
  useEditorVersion(editor);
  const tool = editor.activeTool;
  const options = tool.options as Partial<PaintOptions>;
  const set = (patch: Partial<PaintOptions>) => editor.setToolOptions(patch);

  return (
    <section className="panel tool-options">
      <header className="panel__header">
        <h2>{tool.label}</h2>
      </header>
      <div className="tool-options__body">
        {options.size !== undefined && (
          <Slider
            label="Taille"
            value={options.size}
            min={MIN_BRUSH_SIZE}
            max={Math.min(MAX_BRUSH_SIZE, 500)}
            unit=" px"
            onChange={(size) => set({ size })}
          />
        )}
        {options.hardness !== undefined && tool.id !== 'pencil' && (
          <Slider
            label="Dureté"
            value={Math.round(options.hardness * 100)}
            min={0}
            max={100}
            unit=" %"
            onChange={(v) => set({ hardness: v / 100 })}
          />
        )}
        {options.opacity !== undefined && (
          <Slider
            label="Opacité"
            value={Math.round(options.opacity * 100)}
            min={0}
            max={100}
            unit=" %"
            onChange={(v) => set({ opacity: v / 100 })}
          />
        )}
        {options.pressureSize !== undefined && (
          <label className="option option--check">
            <input
              type="checkbox"
              checked={options.pressureSize}
              onChange={(e) => set({ pressureSize: e.target.checked })}
            />
            Pression du stylet → taille
          </label>
        )}
      </div>
    </section>
  );
}
