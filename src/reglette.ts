import { $ } from "./types";

// Barre de défilement rapide, à droite. Elle apparaît quand la grille bouge et affiche le mois.
export interface Repere { titre: string; annee: string; y: number }

export class Reglette {
  readonly #el = $("#reglette");
  readonly #poignee = $("#reglette .poignee");
  readonly #bulle = $("#reglette .bulle");
  readonly #annees = $("#reglette .annees");
  #reperes: Repere[] = [];
  #course = 0; // distance que la page peut défiler
  #rail = 0;   // distance que la poignée peut parcourir
  #titre = "";
  #image = 0;
  #minuteur = 0;
  #prise: { id: number; ecart: number } | null = null;

  constructor(private readonly reperer: () => Repere[]) {
    addEventListener("scroll", () => { this.#image ||= requestAnimationFrame(() => { this.#image = 0; this.#placer(); this.#montrer(); }); }, { passive: true });
    new ResizeObserver(() => this.mesurer()).observe($("#galerie"));
    addEventListener("resize", () => this.mesurer());
    this.#poignee.addEventListener("pointerdown", e => {
      if (this.#prise || e.button) return;
      e.preventDefault();
      this.#prise = { id: e.pointerId, ecart: e.clientY - this.#part() * this.#rail };
      this.#poignee.setPointerCapture(e.pointerId);
      this.#el.classList.add("prise");
    });
    this.#poignee.addEventListener("pointermove", e => {
      if (this.#prise?.id !== e.pointerId) return;
      const part = Math.min(1, Math.max(0, (e.clientY - this.#prise.ecart) / this.#rail));
      scrollTo({ top: part * this.#course, behavior: "instant" });
    });
    const lacher = (e: PointerEvent) => {
      if (this.#prise?.id !== e.pointerId) return;
      this.#prise = null;
      this.#el.classList.remove("prise");
      this.#montrer();
    };
    this.#poignee.addEventListener("pointerup", lacher);
    this.#poignee.addEventListener("pointercancel", lacher);
    this.#poignee.addEventListener("focus", () => this.#montrer());
    this.#poignee.addEventListener("keydown", e => {
      const ici = this.#indice(), cible = { ArrowDown: ici + 1, ArrowUp: ici - 1, Home: 0, End: this.#reperes.length - 1 }[e.key];
      if (cible === undefined) return;
      e.preventDefault();
      scrollTo({ top: this.#reperes[Math.min(this.#reperes.length - 1, Math.max(0, cible))]?.y ?? 0, behavior: "instant" });
    });
  }

  /** À rappeler quand la grille change : relit une seule fois la place de chaque mois. */
  mesurer(): void {
    this.#reperes = this.reperer();
    this.#course = document.documentElement.scrollHeight - innerHeight;
    this.#el.hidden = this.#course < innerHeight * .4;
    if (this.#el.hidden) return;
    this.#rail = this.#el.clientHeight - this.#poignee.offsetHeight;
    let annee = "", dernier = -99;
    const etiquettes: HTMLElement[] = [];
    for (const r of this.#reperes) {
      if (r.annee === annee) continue;
      annee = r.annee;
      const y = Math.min(1, r.y / this.#course) * this.#rail;
      if (y - dernier < 30) continue;
      dernier = y;
      const e = document.createElement("span");
      e.textContent = annee;
      e.style.transform = `translateY(${y}px)`;
      etiquettes.push(e);
    }
    this.#annees.replaceChildren(...etiquettes);
    this.#placer();
  }

  #part(): number { return this.#course > 0 ? Math.min(1, Math.max(0, scrollY / this.#course)) : 0; }

  /** Dernier mois commencé en haut de l'écran. */
  #indice(): number {
    let bas = 0, haut = this.#reperes.length - 1;
    // Tout en bas, les derniers mois n'atteignent jamais le haut de l'écran : on vise plus bas à mesure qu'on descend.
    const y = scrollY + this.#part() * innerHeight * .6 + 2;
    while (bas < haut) { const m = (bas + haut + 1) >> 1; if ((this.#reperes[m]?.y ?? 0) <= y) bas = m; else haut = m - 1; }
    return bas;
  }

  #placer(): void {
    const part = this.#part(), titre = this.#reperes[this.#indice()]?.titre ?? "";
    this.#poignee.style.transform = `translate3d(0, ${part * this.#rail}px, 0)`;
    if (titre === this.#titre) return;
    this.#titre = titre;
    this.#bulle.textContent = titre;
    this.#poignee.setAttribute("aria-valuenow", String(Math.round(part * 100)));
    this.#poignee.setAttribute("aria-valuetext", titre);
  }

  #montrer(): void {
    this.#el.classList.add("vue-reglette");
    clearTimeout(this.#minuteur);
    this.#minuteur = setTimeout(() => { if (!this.#prise) this.#el.classList.remove("vue-reglette"); }, 1400);
  }
}
