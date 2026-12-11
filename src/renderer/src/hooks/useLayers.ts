import type { Editor, ImageDocument } from '@core/index';
import { useEffect, useReducer } from 'react';
import { isLayerAction, runLayerAction } from '../layers/layer-actions';

/** Re-rend le composant quand la pile de couches, leurs propriétés ou la couche active changent. */
export function useLayers(doc: ImageDocument) {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const offLayers = doc.events.on('layers', bump);
    const offActive = doc.events.on('activeLayer', bump);
    return () => {
      offLayers();
      offActive();
    };
  }, [doc]);
  return { layers: doc.layers, activeLayerId: doc.activeLayerId };
}

/** Actions du menu Calque / Image. */
export function useLayerCommands(editor: Editor, isBlocked: () => boolean): void {
  useEffect(
    () =>
      window.epigimp.onMenuCommand((command) => {
        if (isLayerAction(command) && !isBlocked()) runLayerAction(editor, command);
      }),
    [editor, isBlocked],
  );
}
