import {
  MAX_BRUSH_SIZE,
  MAX_PICK_RADIUS,
  MIN_BRUSH_SIZE,
  type ColorPickerOptions,
  type Editor,
  type PaintOptions,
} from '@core/index';
import { Slider } from '../components/Slider';
import { useEditorVersion } from '../hooks/useEditor';

function PaintToolOptions({ editor }: { editor: Editor }) {
  const tool = editor.activeTool;
  const options = tool.options as PaintOptions;
  const set = (patch: Partial<PaintOptions>) => editor.setToolOptions(patch);
  return (
    <>
      <Slider
        label="Taille"
        value={options.size}
        min={MIN_BRUSH_SIZE}
        max={Math.min(MAX_BRUSH_SIZE, 500)}
        unit=" px"
        onChange={(size) => set({ size })}
      />
      {tool.id !== 'pencil' && (
        <Slider
          label="Dureté"
          value={Math.round(options.hardness * 100)}
          min={0}
          max={100}
          unit=" %"
          onChange={(v) => set({ hardness: v / 100 })}
        />
      )}
      <Slider
        label="Opacité"
        value={Math.round(options.opacity * 100)}
        min={0}
        max={100}
        unit=" %"
        onChange={(v) => set({ opacity: v / 100 })}
      />
      <label className="option option--check">
        <input
          type="checkbox"
          checked={options.pressureSize}
          onChange={(e) => set({ pressureSize: e.target.checked })}
        />
        Pression du stylet → taille
      </label>
      <p className="option__hint">Ctrl + clic : prendre une couleur</p>
    </>
  );
}

function PickerOptions({ editor }: { editor: Editor }) {
  const options = editor.activeTool.options as ColorPickerOptions;
  const set = (patch: Partial<ColorPickerOptions>) => editor.setToolOptions(patch);
  return (
    <>
      <label className="option option--check">
        <input
          type="checkbox"
          checked={options.sampleMerged}
          onChange={(e) => set({ sampleMerged: e.target.checked })}
        />
        Échantillonner l'image fusionnée
      </label>
      <Slider
        label="Rayon de la moyenne"
        value={options.radius}
        min={0}
        max={MAX_PICK_RADIUS}
        unit=" px"
        onChange={(radius) => set({ radius })}
      />
      <fieldset className="option option--radios">
        <legend className="option__label">Couleur modifiée</legend>
        {(['foreground', 'background'] as const).map((target) => (
          <label key={target}>
            <input
              type="radio"
              name="picker-target"
              checked={options.target === target}
              onChange={() => set({ target })}
            />
            {target === 'foreground' ? 'Premier plan' : 'Arrière-plan'}
          </label>
        ))}
      </fieldset>
      <p className="option__hint">Ctrl + clic : l'autre couleur</p>
    </>
  );
}

/** Options de l'outil actif. */
export function ToolOptions({ editor }: { editor: Editor }) {
  useEditorVersion(editor);
  const tool = editor.activeTool;
  return (
    <section className="panel tool-options">
      <header className="panel__header">
        <h2>{tool.label}</h2>
      </header>
      <div className="tool-options__body">
        {tool.id === 'picker' ? (
          <PickerOptions editor={editor} />
        ) : (
          <PaintToolOptions editor={editor} />
        )}
      </div>
    </section>
  );
}
