import { ImageDocument, Layer, rgba } from '@core/index';

/**
 * Document de démonstration (en attendant l'ouverture de fichiers, issue #8) :
 * 4000 × 3000 avec un fond dégradé, une couche semi-transparente et des zones vides,
 * pour vérifier zoom, pan, pixelisation et damier.
 */
export function createDemoDocument(width = 4000, height = 3000): ImageDocument {
  const doc = new ImageDocument(width, height);

  const bg = new Layer(width, height, { name: 'Arrière-plan' });
  const d = bg.data;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      d[i] = (x / width) * 255;
      d[i + 1] = (y / height) * 255;
      d[i + 2] = 160;
      // Grille d'un pixel tous les 100 px pour voir la pixelisation au zoom.
      d[i + 3] = x % 100 === 0 || y % 100 === 0 ? 0 : 255;
    }
  }
  doc.addLayer(bg);

  const overlay = new Layer(Math.floor(width / 2), Math.floor(height / 2), {
    name: 'Calque semi-transparent',
    offsetX: Math.floor(width / 4),
    offsetY: Math.floor(height / 4),
    opacity: 0.6,
    fill: rgba(255, 255, 255, 200),
  });
  // Un damier de 1 px dans le coin, pour tester le rendu pixelisé.
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      overlay.setPixel(x, y, (x + y) % 2 ? rgba(0, 0, 0) : rgba(255, 0, 0));
    }
  }
  doc.addLayer(overlay);
  return doc;
}
