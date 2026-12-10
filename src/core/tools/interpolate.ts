export interface StrokePoint {
  x: number;
  y: number;
  pressure: number;
}

/**
 * Répartit des tampons à intervalle régulier le long du chemin du pointeur,
 * pour qu'un mouvement rapide (événements espacés) donne un trait continu.
 */
export class StrokeInterpolator {
  private last: StrokePoint | null = null;
  /** Distance parcourue depuis le dernier tampon. */
  private travelled = 0;

  /** @param spacing distance entre deux tampons, fonction de la pression. */
  constructor(private readonly spacing: (pressure: number) => number) {}

  /** Ajoute un point et retourne les tampons à poser. */
  add(point: StrokePoint): StrokePoint[] {
    const last = this.last;
    this.last = point;
    if (!last) return [point];

    const dx = point.x - last.x;
    const dy = point.y - last.y;
    const length = Math.hypot(dx, dy);
    if (length === 0) return [];

    const dabs: StrokePoint[] = [];
    let pos = 0; // position le long du segment
    for (;;) {
      const step = Math.max(0.25, this.spacing(lerp(last.pressure, point.pressure, pos / length)));
      const next = pos + (step - this.travelled);
      if (next > length) break;
      pos = next;
      this.travelled = 0;
      const t = pos / length;
      dabs.push({
        x: last.x + dx * t,
        y: last.y + dy * t,
        pressure: lerp(last.pressure, point.pressure, t),
      });
    }
    this.travelled += length - pos;
    return dabs;
  }
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
