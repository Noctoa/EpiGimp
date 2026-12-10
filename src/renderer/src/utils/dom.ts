/** Vrai si l'événement clavier vise un champ de saisie (les raccourcis ne doivent pas s'y appliquer). */
export function isTextInput(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}
