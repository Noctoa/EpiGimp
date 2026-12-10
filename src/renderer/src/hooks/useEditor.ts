import {
  MAX_BRUSH_SIZE,
  MIN_BRUSH_SIZE,
  toHex,
  type Editor,
  type ImageDocument,
  type PaintOptions,
} from '@core/index';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { isTextInput } from '../utils/dom';

/** Re-rend le composant quand l'outil actif ou ses options changent. */
export function useEditorVersion(editor: Editor): number {
  const subscribe = useCallback(
    (onChange: () => void) => editor.events.on('tools', onChange),
    [editor],
  );
  return useSyncExternalStore(subscribe, () => editor.version);
}

/** Couleurs de premier plan / arrière-plan, mises à jour en direct. */
export function useDocColors(doc: ImageDocument) {
  const subscribe = useCallback((onChange: () => void) => doc.events.on('colors', onChange), [doc]);
  useSyncExternalStore(subscribe, () => `${toHex(doc.foreground)}${toHex(doc.background)}`);
  return { foreground: doc.foreground, background: doc.background };
}

const SIZE_STEP = 1.15;

/**
 * Raccourcis des outils (comme GIMP) : P pinceau, N crayon, Maj+E gomme,
 * X inverser les couleurs, D couleurs par défaut, [ et ] taille de l'outil.
 */
export function useToolShortcuts(editor: Editor): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || isTextInput(e.target)) return;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const tool = editor.tools.find((t) => {
        const sc = t.shortcut?.toLowerCase();
        return sc === (e.shiftKey ? `shift+${key}` : key);
      });
      if (tool) {
        editor.setActiveTool(tool.id);
      } else if (key === 'x' && !e.shiftKey) {
        editor.doc.swapColors();
      } else if (key === 'd' && !e.shiftKey) {
        editor.doc.resetColors();
      } else if (key === '[' || key === ']') {
        const options = editor.activeTool.options as Partial<PaintOptions>;
        if (typeof options.size !== 'number') return;
        const next = key === ']' ? options.size * SIZE_STEP : options.size / SIZE_STEP;
        const rounded = key === ']' ? Math.ceil(next) : Math.floor(next);
        editor.setToolOptions({
          size: Math.min(MAX_BRUSH_SIZE, Math.max(MIN_BRUSH_SIZE, rounded)),
        });
      } else {
        return;
      }
      e.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editor]);
}
