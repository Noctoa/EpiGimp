/** Modes de fusion des couches (formules implémentées dans l'issue #13). */
export const BLEND_MODES = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'lighten',
  'darken',
  'difference',
  'addition',
  'subtract',
  'soft-light',
] as const;

export type BlendMode = (typeof BLEND_MODES)[number];
