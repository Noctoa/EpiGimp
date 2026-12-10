export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  onChange: (value: number) => void;
}

export function Slider({ label, value, min, max, unit = '', onChange }: SliderProps) {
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
