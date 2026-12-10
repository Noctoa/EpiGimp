import { useCallback, type PointerEvent as ReactPointerEvent } from 'react';

/**
 * Gestionnaire `onPointerDown` pour une zone qu'on fait glisser (carré de couleur,
 * barre de teinte…). `onChange` reçoit la position relative à l'élément, dans [0, 1].
 */
export function usePointerDrag(onChange: (x: number, y: number) => void) {
  return useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      const el = e.currentTarget;
      const emit = (ev: { clientX: number; clientY: number }) => {
        const r = el.getBoundingClientRect();
        const clamp = (v: number) => Math.min(1, Math.max(0, v));
        onChange(clamp((ev.clientX - r.left) / r.width), clamp((ev.clientY - r.top) / r.height));
      };
      el.setPointerCapture(e.pointerId);
      emit(e);
      const move = (ev: PointerEvent) => emit(ev);
      const up = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    },
    [onChange],
  );
}
