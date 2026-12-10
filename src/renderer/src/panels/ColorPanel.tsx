import {
  colorEquals,
  fromHex,
  hsvToRgb,
  rgbToHsv,
  toHex,
  type ColorTarget,
  type Hsv,
  type ImageDocument,
  type Rgba,
} from '@core/index';
import { useState, type CSSProperties } from 'react';
import { Slider } from '../components/Slider';
import { useDocColors } from '../hooks/useEditor';
import { usePointerDrag } from '../hooks/usePointerDrag';
import { useStore, type Store } from '../utils/store';

export interface ColorPanelProps {
  doc: ImageDocument;
  /** Couleur en cours d'édition (partagée avec la boîte à outils). */
  target: Store<ColorTarget>;
}

const css = (c: Rgba) => `rgba(${c.r}, ${c.g}, ${c.b}, ${c.a / 255})`;

/**
 * Sélecteur de couleur façon GIMP : carré saturation / valeur, barres de teinte et
 * d'alpha, curseurs RVB, champs TSV et hexadécimal. Agit en direct sur la couleur
 * de premier plan ou d'arrière-plan.
 */
export function ColorPanel({ doc, target: targetStore }: ColorPanelProps) {
  const target = useStore(targetStore);
  const colors = useDocColors(doc);
  const color = colors[target];

  // La teinte est conservée tant que la couleur affichée vient de ce panneau :
  // sur un gris ou du noir, elle n'est pas déductible du RVB.
  const [state, setState] = useState(() => ({ hsv: rgbToHsv(color), color }));
  let hsv = state.hsv;
  if (!colorEquals(state.color, color)) {
    hsv = rgbToHsv(color, state.hsv.h);
    setState({ hsv, color });
  }

  const apply = (next: Rgba, nextHsv: Hsv = rgbToHsv(next, hsv.h)) => {
    setState({ hsv: nextHsv, color: next });
    doc.setColors({ [target]: next });
  };
  const setHsv = (next: Hsv) => apply(hsvToRgb(next, color.a), next);
  const setChannel = (channel: keyof Rgba, value: number) => {
    const next: Rgba = { ...color, [channel]: value };
    // Changer l'alpha ne doit pas recalculer (ni faire sauter) la teinte.
    apply(next, channel === 'a' ? hsv : undefined);
  };

  const onSvDrag = usePointerDrag((x, y) => setHsv({ h: hsv.h, s: x, v: 1 - y }));
  const onHueDrag = usePointerDrag((x) => setHsv({ ...hsv, h: Math.min(359.999, x * 360) }));
  const onAlphaDrag = usePointerDrag((x) => apply({ ...color, a: Math.round(x * 255) }, hsv));

  // Saisie hexadécimale en cours (null = afficher la couleur courante).
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const pure = hsvToRgb({ h: hsv.h, s: 1, v: 1 });

  return (
    <section className="panel color-panel">
      <header className="panel__header">
        <h2>Couleur</h2>
        <div className="color-panel__targets" role="tablist">
          {(['foreground', 'background'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={target === t}
              onClick={() => targetStore.set(t)}
            >
              {t === 'foreground' ? 'Premier plan' : 'Arrière-plan'}
            </button>
          ))}
        </div>
      </header>

      <div className="color-panel__body">
        <div
          className="color-panel__sv"
          style={{ backgroundColor: css(pure) }}
          onPointerDown={onSvDrag}
          aria-label="Saturation et valeur"
        >
          <span
            className="color-panel__thumb"
            style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }}
          />
        </div>
        <div className="color-panel__bar color-panel__bar--hue" onPointerDown={onHueDrag}>
          <span className="color-panel__marker" style={{ left: `${(hsv.h / 360) * 100}%` }} />
        </div>
        <div
          className="color-panel__bar color-panel__bar--alpha"
          onPointerDown={onAlphaDrag}
          style={{
            backgroundImage: `linear-gradient(to right, transparent, ${css({ ...color, a: 255 })}), var(--checker)`,
            backgroundSize: '100% 100%, 10px 10px',
          }}
        >
          <span className="color-panel__marker" style={{ left: `${(color.a / 255) * 100}%` }} />
        </div>

        <div className="color-panel__preview">
          <span style={{ '--swatch': css(color) } as CSSProperties} />
          <label className="color-panel__hex">
            Hex
            <input
              value={hexDraft ?? toHex(color)}
              spellCheck={false}
              onChange={(e) => {
                setHexDraft(e.target.value);
                const c = fromHex(e.target.value, color.a);
                if (c && /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(e.target.value.trim())) apply(c);
              }}
              onBlur={() => setHexDraft(null)}
            />
          </label>
        </div>

        <Slider
          label="Rouge"
          value={color.r}
          min={0}
          max={255}
          onChange={(v) => setChannel('r', v)}
        />
        <Slider
          label="Vert"
          value={color.g}
          min={0}
          max={255}
          onChange={(v) => setChannel('g', v)}
        />
        <Slider
          label="Bleu"
          value={color.b}
          min={0}
          max={255}
          onChange={(v) => setChannel('b', v)}
        />
        <Slider
          label="Alpha"
          value={color.a}
          min={0}
          max={255}
          onChange={(v) => setChannel('a', v)}
        />

        <div className="color-panel__hsv">
          <NumberField
            label="T"
            value={hsv.h}
            max={359}
            unit="°"
            onChange={(h) => setHsv({ ...hsv, h })}
          />
          <NumberField
            label="S"
            value={hsv.s * 100}
            max={100}
            unit="%"
            onChange={(s) => setHsv({ ...hsv, s: s / 100 })}
          />
          <NumberField
            label="V"
            value={hsv.v * 100}
            max={100}
            unit="%"
            onChange={(v) => setHsv({ ...hsv, v: v / 100 })}
          />
        </div>
      </div>
    </section>
  );
}

function NumberField(props: {
  label: string;
  value: number;
  max: number;
  unit: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="color-panel__number" title={props.unit === '°' ? 'Teinte' : undefined}>
      <span>{props.label}</span>
      <input
        type="number"
        min={0}
        max={props.max}
        value={Math.round(props.value)}
        onChange={(e) => {
          if (e.target.value === '') return;
          props.onChange(Math.min(props.max, Math.max(0, Number(e.target.value))));
        }}
      />
      <span>{props.unit}</span>
    </label>
  );
}
