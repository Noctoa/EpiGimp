import type { History } from '@core/index';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { isTextInput } from '../utils/dom';

/** Re-rend le composant à chaque changement de l'historique. */
export function useHistoryVersion(history: History): number {
  const subscribe = useCallback(
    (onChange: () => void) => history.events.on('change', onChange),
    [history],
  );
  return useSyncExternalStore(subscribe, () => history.version);
}

/**
 * Annuler / refaire depuis le menu natif (Ctrl+Z, Ctrl+Maj+Z : raccourcis portés par
 * le menu, qui capture ces touches) et Ctrl+Y en complément.
 * Dans un champ texte, la commande s'applique au texte et non au document.
 */
export function useHistoryCommands(history: History): void {
  useEffect(() => {
    const run = (command: 'undo' | 'redo') => {
      if (isTextInput(document.activeElement)) {
        document.execCommand(command);
      } else if (command === 'undo') {
        history.undo();
      } else {
        history.redo();
      }
    };

    const offMenu = window.epigimp.onMenuCommand(run);

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyY') {
        e.preventDefault();
        run('redo');
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      offMenu();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [history]);
}
