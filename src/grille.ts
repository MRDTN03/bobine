import type { Repere } from "./reglette";
import { $, type OptionsLecture, type Source, type Souvenir, type Vignette } from "./types";

// Grille de vignettes groupées par mois. Chaque mois est découpé en blocs de hauteur connue ;
// seuls les blocs proches de l'écran contiennent des images.
const mois = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" });
const jour = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const majuscule = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const BLOC = 24; // des rangées pleines avec 4, 6 ou 8 colonnes
const VIDEO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.500v15a1 1 0 0 0 1.500.850l12-7.500a1 1 0 0 0 0-1.700l-12-7.500A1 1 0 0 0 7 4.500z"/></svg>';

interface Bloc { el: ElementBloc; section: HTMLElement; debut: number; nombre: number; arret?: AbortController | undefined }
interface ElementBloc extends HTMLDivElement { bloc?: Bloc }

export class Grille {
  #blocs: Bloc[] = [];
  #souvenirs: Souvenir[] = [];
  #source?: Source;
  #colonnes = 4;
  #observateur: IntersectionObserver;

  constructor(private readonly element: HTMLElement, ouvrir: (i: number, vignette: Vignette) => void) {
    element.addEventListener("click", e => {
      const c = (e.target as Element).closest<Vignette>(".case");
      if (c) ouvrir(Number(c.dataset.i), c);
    });
    this.#observateur = new IntersectionObserver(vus => {
      for (const v of vus) {
        const bloc = (v.target as ElementBloc).bloc;
        if (bloc) v.isIntersecting ? this.#remplir(bloc) : this.#vider(bloc);
      }
    }, { rootMargin: "70% 0px" });
    new ResizeObserver(() => this.#mesurer()).observe(document.documentElement);
  }

  afficher(souvenirs: Souvenir[], source: Source): void {
    this.#observateur.disconnect();
    this.#blocs.forEach(b => this.#vider(b));
    this.#blocs = [];
    this.#source = source;
    this.#souvenirs = souvenirs;
    const sections: HTMLElement[] = [];
    let titre = "", section: HTMLElement | undefined;
    souvenirs.forEach((s, i) => {
      const t = majuscule(mois.format(s.quand));
      if (!section || t !== titre) {
        titre = t;
        section = document.createElement("section");
        section.className = "mois";
        const h2 = document.createElement("h2");
        h2.textContent = t;
        section.append(h2);
        sections.push(section);
      }
      let bloc = this.#blocs.at(-1);
      if (!bloc || bloc.section !== section || bloc.nombre === BLOC) {
        const el: ElementBloc = document.createElement("div");
        el.className = "cases";
        section.append(el);
        this.#blocs.push(bloc = el.bloc = { el, section, debut: i, nombre: 0 });
      }
      bloc.nombre++;
    });
    this.#mesurer();
    this.element.replaceChildren(...sections);
    this.#blocs.forEach(b => this.#observateur.observe(b.el));
  }

  #mesurer(): void {
    this.#colonnes = innerWidth >= 1200 ? 8 : innerWidth >= 700 ? 6 : 4;
    this.element.style.setProperty("--col", String(this.#colonnes));
    this.element.style.setProperty("--barre", innerWidth - document.documentElement.clientWidth + "px");
    for (const b of this.#blocs) b.el.style.setProperty("--lignes", String(Math.ceil(b.nombre / this.#colonnes)));
  }

  #remplir(b: Bloc): void {
    if (b.arret) return;
    b.arret = new AbortController();
    const cases: Vignette[] = [];
    for (const [k, souvenir] of this.#souvenirs.slice(b.debut, b.debut + b.nombre).entries()) {
      const c: Vignette = document.createElement("button");
      c.className = "case";
      c.dataset.i = String(b.debut + k);
      c.ariaLabel = `${souvenir.type === "video" ? "Vidéo" : "Photo"} du ${jour.format(souvenir.quand)}`;
      if (souvenir.type === "video") c.innerHTML = VIDEO;
      cases.push(c);
      this.#charger(souvenir, c, b.arret.signal).catch(() => {});
    }
    b.el.append(...cases);
  }

  #vider(b: Bloc): void {
    b.arret?.abort();
    b.arret = undefined;
    b.el.replaceChildren();
  }

  async #charger(souvenir: Souvenir, c: Vignette, signal: AbortSignal): Promise<void> {
    const blob = this.#source && await miniatureDe(souvenir, this.#source, signal);
    if (!blob || signal.aborted) return;
    const img = new Image();
    img.alt = "";
    img.src = URL.createObjectURL(blob);
    try { await img.decode(); }
    finally { URL.revokeObjectURL(img.src); }
    if (signal.aborted) return;
    c.apercu = blob; // réutilisé tel quel par le plein écran
    img.className = "pret";
    c.prepend(img);
  }

  /** Où commence chaque mois, pour la barre de défilement. */
  reperes(): Repere[] {
    const haut = this.element.offsetTop, entete = $("#galerie header").offsetHeight;
    return [...this.element.children].map(s => {
      const titre = s.firstElementChild?.textContent ?? "";
      return { titre, annee: titre.slice(-4), y: Math.max(0, haut + (s as HTMLElement).offsetTop - this.element.offsetTop - entete) };
    });
  }

  /** Amène un souvenir à l'écran s'il dépasse, en bougeant le moins possible, et renvoie sa vignette. */
  montrer(i: number): Vignette | null {
    const b = this.#blocs.findLast(b => b.debut <= i);
    if (!b) return null;
    const h = b.el.offsetHeight / Math.ceil(b.nombre / this.#colonnes);
    const haut = b.el.getBoundingClientRect().top + Math.floor((i - b.debut) / this.#colonnes) * h;
    const mini = $("#galerie header").offsetHeight + 44, maxi = innerHeight - $("#onglets").offsetHeight - h;
    if (haut < mini || haut > maxi) scrollBy({ top: haut - (haut < mini ? mini : maxi), behavior: "instant" });
    this.#remplir(b);
    return (b.el.children[i - b.debut] as Vignette | undefined) ?? null;
  }
}

/** Sans miniature, une photo se sert d'elle-même ; une vidéo garde une case vide. */
export function miniatureDe(s: Souvenir, source: Source, signal: AbortSignal): Promise<Blob> | null {
  const options: OptionsLecture = { signal };
  if (s.miniature) return source.miniature(s.miniature, options);
  return s.type === "photo" ? source.fichier(s.fichier, options) : null;
}
