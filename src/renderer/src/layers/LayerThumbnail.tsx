import { layerThumbnail, type ImageDocument, type Layer } from '@core/index';
import { useEffect, useRef } from 'react';

export const THUMB_SIZE = 36;
/** Pendant un trait, la vignette se met à jour au plus toutes les 200 ms. */
const THROTTLE_MS = 200;

/** Vignette d'une couche sur damier, mise à jour quand ses pixels changent. */
export function LayerThumbnail({ doc, layer }: { doc: ImageDocument; layer: Layer }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const draw = () => {
      const t = layerThumbnail(layer, THUMB_SIZE, THUMB_SIZE);
      canvas.width = t.width;
      canvas.height = t.height;
      ctx.putImageData(
        new ImageData(t.data as Uint8ClampedArray<ArrayBuffer>, t.width, t.height),
        0,
        0,
      );
    };
    draw();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = doc.events.on('pixels', ({ layerId }) => {
      if (layerId !== layer.id || timer) return;
      timer = setTimeout(() => {
        timer = null;
        draw();
      }, THROTTLE_MS);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [doc, layer]);

  return (
    <span className="layer-thumb">
      <canvas ref={ref} className="layer-thumb__canvas" />
    </span>
  );
}
