import { miniatureDe } from "./grille";
import { rayons, retour, type Recap } from "./recaps";
import { $, type Source, type Souvenir } from "./types";

const LECTURE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.500v15a1 1 0 0 0 1.500.850l12-7.500a1 1 0 0 0 0-1.700l-12-7.500A1 1 0 0 0 7 4.500z"/></svg>';

interface Carte extends HTMLButtonElement { recap?: Recap; grande?: boolean }

/** L'onglet Récaps : une grande carte, puis des rangées à faire glisser. */
export class PageRecaps {
  readonly #el = $("#recaps");
  readonly #contenu = $("#recaps-contenu");
  readonly #observateur: IntersectionObserver;
  #source?: Source;
  #souvenirs: Souvenir[] = [];
  #arret = new AbortController();
  #ajour = false;

  constructor(ouvrir: (r: Recap, carte: HTMLElement) => void) {
    this.#contenu.addEventListener("click", e => {
      const c = (e.target as Element).closest<Carte>(".recap");
      if (c?.recap) ouvrir(c.recap, c);
    });
    this.#observateur = new IntersectionObserver(vus => {
      for (const v of vus) if (v.isIntersecting) { this.#observateur.unobserve(v.target); void this.#illustrer(v.target as Carte); }
    }, { root: this.#el, rootMargin: "50% 60%" });
  }

  get ouverte(): boolean { return this.#el.classList.contains("ouverte"); }

  donner(souvenirs: Souvenir[], source: Source): void {
    this.#souvenirs = souvenirs;
    this.#source = source;
    this.#ajour = false;
    if (this.ouverte) this.#dessiner();
  }

  montrer(oui: boolean): void {
    // Les récaps ne sont calculés qu'à la première visite, puis gardés.
    if (oui && !this.#ajour) this.#dessiner();
    this.#el.classList.toggle("ouverte", oui);
    this.#el.inert = !oui;
  }

  #dessiner(): void {
    this.#ajour = true;
    this.#observateur.disconnect();
    this.#arret.abort();
    this.#arret = new AbortController();
    const listes = rayons(this.#souvenirs);
    const une = retour(this.#souvenirs, new Date()) ?? listes[0]?.recaps[0];
    if (!une) {
      const p = document.createElement("p");
      p.className = "etat";
      p.textContent = "Tes récaps apparaîtront ici dès que tu auras quelques souvenirs.";
      this.#contenu.replaceChildren(p);
      return;
    }
    this.#contenu.replaceChildren(this.#carte(une, true), ...listes.map(({ nom, recaps }) => {
      const s = document.createElement("section"), h2 = document.createElement("h2"), rangee = document.createElement("div");
      h2.textContent = nom;
      rangee.className = "rangee " + (nom === "Années" ? "annees-r" : nom === "Saisons" ? "saisons" : "moments");
      rangee.append(...recaps.filter(r => r !== une).map(r => this.#carte(r)));
      s.append(h2, rangee);
      return s;
    }).filter(s => s.lastElementChild?.childElementCount));
    this.#contenu.querySelectorAll(".recap").forEach(c => this.#observateur.observe(c));
  }

  #carte(recap: Recap, grande = false): Carte {
    const c: Carte = document.createElement("button"), t = document.createElement("strong"), d = document.createElement("span");
    c.className = grande ? "recap une" : "recap";
    c.recap = recap;
    c.grande = grande;
    t.textContent = recap.titre;
    d.textContent = recap.detail;
    c.append(t, d);
    if (grande) {
      const b = document.createElement("span");
      b.className = "regarder";
      b.innerHTML = LECTURE;
      b.append("Regarder");
      c.append(b);
    }
    return c;
  }

  async #illustrer(c: Carte): Promise<void> {
    const s = c.recap?.couverture, source = this.#source, { signal } = this.#arret;
    if (!s || !source) return;
    const poser = async (blob: Blob | null) => {
      if (!blob || signal.aborted) return;
      const img = new Image(), adresse = URL.createObjectURL(blob);
      img.alt = "";
      img.src = adresse;
      try { await img.decode(); } finally { URL.revokeObjectURL(adresse); }
      if (signal.aborted) return;
      const avant = c.querySelector("img");
      c.insertBefore(img, avant ? avant.nextSibling : c.firstChild);
    };
    try {
      await poser(await miniatureDe(s, source, signal));
      // La grande carte mérite la photo en pleine qualité.
      if (c.grande && s.miniature && s.type === "photo") await poser(await source.fichier(s.fichier, { signal }));
    } catch { /* sans image, la carte garde son fond de couleur */ }
  }
}
