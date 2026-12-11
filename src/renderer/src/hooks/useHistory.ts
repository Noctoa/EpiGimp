import type { Editor, History } from '@core/index';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { isTextInput } from '../utils/dom';

const NEVER = () => false;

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
 * Pendant un trait, « annuler » abandonne le trait en cours.
 */
export function useHistoryCommands(editor: Editor, isBlocked: () => boolean = NEVER): void {
  useEffect(() => {
    const run = (command: 'undo' | 'redo') => {
      // Pendant un enregistrement, le document ne doit pas changer.
      if (isBlocked()) return;
      if (isTextInput(document.activeElement)) {
        document.execCommand(command);
      } else if (command === 'undo') {
        editor.undo();
      } else {
        editor.redo();
      }
    };

    const offMenu = window.epigimp.onMenuCommand((command) => {
      if (command === 'undo' || command === 'redo') run(command);
    });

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
  }, [editor, isBlocked]);
}
