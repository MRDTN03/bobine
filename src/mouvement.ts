// Animations. Tout passe par transform et opacity, calculées d'avance puis confiées au
// navigateur : elles restent fluides même si l'appli charge une photo au même moment.
export interface Point { x: number; y: number }
export interface Mouvement extends Animation { fini: Promise<boolean> }

const PAS = 1000 / 60;
const RAIDEUR = 0.018; // par ms : plus grand = plus vif

export const reduit = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Trajectoire d'un ressort sans rebond qui ramène {x, y} à zéro en partant à la vitesse v (px/ms). */
export function ressort(p: Point, v: Point): Point[] {
  const points: Point[] = [];
  // Trop d'élan ferait dépasser la cible : on le limite à ce que le ressort peut absorber.
  const borner = (x0: number, v0: number) => x0 * v0 < 0 ? Math.sign(v0) * Math.min(Math.abs(v0), RAIDEUR * Math.abs(x0)) : v0;
  const vx = borner(p.x, v.x), vy = borner(p.y, v.y);
  const axe = (x0: number, v0: number, t: number) => (x0 + (v0 + RAIDEUR * x0) * t) * Math.exp(-RAIDEUR * t);
  for (let t = 0; t < 1200; t += PAS) {
    const x = axe(p.x, vx, t), y = axe(p.y, vy, t);
    points.push({ x, y });
    if (t > 100 && Math.hypot(x, y) < 0.4) break;
  }
  points.push({ x: 0, y: 0 });
  return points;
}

/** Lance une animation. `fini` vaut true si elle est allée au bout, false si elle a été interrompue. */
export function animer(el: Element, images: Keyframe[], duree: number, courbe = "linear"): Mouvement {
  const a = el.animate(images, { duration: reduit() ? 1 : duree, easing: courbe, fill: "backwards" });
  return Object.assign(a, { fini: a.finished.then(() => true, () => false) });
}

export const dureeDe = (points: Point[]): number => (points.length - 1) * PAS;

/** Position actuelle sur une trajectoire en cours. */
export function lirePoint(points: Point[], temps: number): Point {
  const n = Math.min(points.length - 1, Math.max(0, temps / PAS)), r = n % 1;
  const a = points[Math.floor(n)] ?? { x: 0, y: 0 }, b = points[Math.ceil(n)] ?? a;
  return { x: a.x + (b.x - a.x) * r, y: a.y + (b.y - a.y) * r };
}

/** Vitesse du doigt (px/ms) sur les 80 dernières millisecondes. */
export class Vitesse {
  #points: (Point & { t: number })[] = [];
  noter(e: PointerEvent): void {
    this.#points.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
    while (e.timeStamp - (this.#points[0]?.t ?? e.timeStamp) > 80) this.#points.shift();
  }
  lire(maintenant: number): Point {
    const a = this.#points[0], b = this.#points.at(-1);
    if (!a || !b) return { x: 0, y: 0 };
    const ms = b.t - a.t;
    // Doigt immobile avant d'être levé : aucune vitesse.
    if (ms <= 0 || maintenant - b.t > 60) return { x: 0, y: 0 };
    return { x: (b.x - a.x) / ms, y: (b.y - a.y) / ms };
  }
}
