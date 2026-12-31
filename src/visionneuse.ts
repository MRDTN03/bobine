// Plein écran : la photo grandit depuis sa vignette, on glisse à gauche/droite pour naviguer,
// vers le bas pour la reposer dans la grille.
import { CONFIG } from "./config.js";
import { miniatureDe } from "./grille";
import { animer, dureeDe, lirePoint, reduit, ressort, Vitesse, type Mouvement, type Point } from "./mouvement";
import { $, type Souvenir, type Source, type Vignette } from "./types";

const jour = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const heure = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
const PAUSE = '<svg class="pause" viewBox="0 0 24 24"><path d="M7 4.500v15a1 1 0 0 0 1.500.850l12-7.500a1 1 0 0 0 0-1.700l-12-7.500A1 1 0 0 0 7 4.500z"/></svg>';
const GARDES = 8; // fichiers complets gardés en mémoire vive
const TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", mp4: "video/mp4", mov: "video/mp4" };
const ESPACE = 16; // entre deux souvenirs, visible pendant le glissement
const VOL = 300, COURBE = "cubic-bezier(.22, .9, .24, 1)";
const REPOS: Point = { x: 0, y: 0 };

const descente = (y: number) => Math.min(1, Math.max(0, y) / innerHeight);
const transforme = ({ x, y }: Point) => `translate3d(${x}px, ${y}px, 0) scale(${1 - descente(y) * .55})`;
const voile = ({ y }: Point) => Math.max(0, 1 - descente(y) * 1.5);

/** Un souvenir présent dans la piste. */
interface Vue {
  readonly el: HTMLElement;
  readonly cadre: HTMLElement;
  readonly barre: HTMLElement;
  readonly arret: AbortController;
  readonly adresses: string[];
  readonly souvenir: Souvenir;
  image: HTMLImageElement | null;
  apercuPret: Promise<void>;
  message: HTMLElement | null;
  video: HTMLVideoElement | null;
  taille: [number, number];
  charge: Promise<void> | null;
  complet: boolean;
}
interface Fichier { blob: Blob; ext: string }
/** Où se trouve la photo pendant son vol : sa transformation et son recadrage. */
interface Cadrage { transform: string; opacity?: number; coupe?: string }
interface Geste { id: number; x: number; y: number; depart: Point; bouge: boolean; axe: "x" | "y" | null; vitesse: Vitesse }
interface Reglages {
  annoncer(texte: string): void;
  trouverCase(i: number): Vignette | null;
  surFermeture(): void;
}

export class Visionneuse {
  readonly #el = $("#visionneuse");
  readonly #piste = $(".piste");
  readonly #voile = $(".voile");
  readonly #partage = $<HTMLButtonElement>("#partager");
  readonly #enregistrement = $<HTMLButtonElement>("#enregistrer");
  #souvenirs: Souvenir[] = [];
  #source?: Source;
  #vues = new Map<number, Vue>();
  #fichiers = new Map<string, Fichier>();
  #i = -1;
  #position = REPOS;
  #retour: { points: Point[]; piste: Mouvement; autres: Mouvement[] } | null = null;
  #vol: Promise<void> | null = null;
  #envol: Mouvement | null = null;
  #fermeture: object | null = null;
  #cible: Vignette | null = null;
  #historique = false;
  #hauteur = innerHeight; // de la zone photo, au-dessus des boutons
  #suivi?: AbortController;

  constructor(private readonly reglages: Reglages) {
    $("#fermer").onclick = () => this.demanderFermeture();
    $("#precedent").onclick = () => this.#aller(-1);
    $("#suivant").onclick = () => this.#aller(1);
    this.#partage.onclick = () => void this.#partager();
    this.#enregistrement.onclick = () => this.#enregistrer();
    addEventListener("keydown", e => {
      if (!this.ouverte) return;
      if (e.key === "ArrowRight") this.#aller(1);
      else if (e.key === "ArrowLeft") this.#aller(-1);
      else if (e.key === "Escape") this.demanderFermeture();
      else if (e.key === "Tab") this.#retenirFocus(e);
      else if (/^(Arrow|Page|Home|End)/.test(e.key)) e.preventDefault(); // la grille ne défile pas dessous
    });
    this.#el.addEventListener("wheel", e => e.preventDefault(), { passive: false });
    // Le bouton retour d'Android ferme le plein écran au lieu de quitter l'appli.
    addEventListener("popstate", () => { if (this.ouverte) void this.#fermer(); });
    document.addEventListener("visibilitychange", () => {
      const v = this.#courante;
      if (!v?.video || !this.ouverte) return;
      if (document.hidden) v.video.pause();
      else if (!v.el.classList.contains("arret")) v.video.play().catch(() => {});
    });
    addEventListener("resize", () => { if (this.ouverte) this.#hauteur = this.#piste.clientHeight; });
    this.#gestes();
  }

  get ouverte(): boolean { return !this.#el.hidden && !this.#fermeture; }
  get #courante(): Vue | undefined { return this.#vues.get(this.#i); }

  // ---------- Ouvrir et fermer ----------

  async ouvrir(i: number, souvenirs: Souvenir[], source: Source, vignette: Vignette): Promise<void> {
    if (this.#fermeture) this.#ranger();
    this.#souvenirs = souvenirs;
    if (this.#source !== source) this.#fichiers.clear();
    this.#source = source;
    if (!CONFIG.demo) try { history.pushState({ bobine: "souvenir" }, ""); this.#historique = true; } catch { this.#historique = false; }

    this.#poser(REPOS);
    this.#voile.style.opacity = this.#piste.style.opacity = "0";
    this.#el.classList.add("nu", "seul");
    this.#el.hidden = false;
    this.#hauteur = this.#piste.clientHeight;
    document.body.classList.add("plein-ecran");
    const { promise, resolve } = Promise.withResolvers<void>();
    this.#vol = promise;
    const pret = this.#placer(i, vignette.apercu);
    $("#fermer").focus({ preventScroll: true });
    await pret;
    this.#piste.style.opacity = "";
    if (this.ouverte) {
      this.#el.classList.remove("nu");
      const depart = vignette.apercu && this.#cadrer(vignette);
      if (depart) this.#cacher(vignette);
      animer(this.#voile, [{ opacity: 0 }, { opacity: 1 }], VOL, "ease-out");
      this.#voile.style.opacity = "";
      this.#envol = this.#voler(depart ?? { transform: "scale(.92)", opacity: 0 }, null);
      await this.#envol.fini;
      this.#envol = null;
    }
    if (this.ouverte) this.#el.classList.remove("seul");
    this.#vol = null;
    resolve();
  }

  demanderFermeture(): void {
    if (this.#fermeture) return;
    if (this.#historique) history.back(); else void this.#fermer();
  }

  async #fermer(): Promise<void> {
    const jeton = this.#fermeture = {};
    this.#el.classList.add("nu", "seul", "ferme");
    this.#courante?.video?.pause();
    const vignette = this.#viser();
    const opacite = getComputedStyle(this.#voile).opacity;
    animer(this.#voile, [{ opacity: opacite }, { opacity: 0 }], VOL * .8, "ease-out");
    this.#voile.style.opacity = "0";
    const arrivee: Cadrage = vignette && !reduit() ? this.#cadrer(vignette) : { transform: "scale(.92)", opacity: 0 };
    await this.#voler(null, arrivee).fini;
    if (this.#fermeture === jeton) this.#ranger();
  }

  #ranger(): void {
    this.#fermeture = null;
    this.#el.hidden = true;
    document.body.classList.remove("plein-ecran");
    this.#el.classList.remove("ferme", "seul", "nu");
    this.#vues.forEach(v => this.#retirer(v));
    this.#vues.clear();
    this.#piste.getAnimations().forEach(a => a.cancel());
    const vignette = this.#cible;
    this.#cacher(null);
    this.#poser(REPOS);
    vignette?.focus({ preventScroll: true });
    this.reglages.surFermeture();
  }

  /** Fait voler la photo d'un cadre à un autre ; null = la position actuelle, ou le plein écran. */
  #voler(depart: Cadrage | null, arrivee: Cadrage | null): Mouvement {
    const cadre = this.#courante?.cadre ?? this.#piste;
    const avant: Cadrage = depart ?? { transform: getComputedStyle(this.#piste).transform, coupe: getComputedStyle(cadre).clipPath };
    this.#piste.getAnimations().forEach(a => a.cancel());
    const etape = (e: Cadrage | null) => ({ transform: e?.transform ?? "none", opacity: e?.opacity ?? 1 });
    const coupe = (e: Cadrage | null) => e?.coupe && e.coupe !== "none" ? e.coupe : this.#coupe(1, 1);
    const [avantCoupe, apresCoupe] = [coupe(avant), coupe(arrivee)];
    // Le recadrage ne sert que si la photo n'a pas la forme de sa vignette.
    if (avantCoupe !== apresCoupe) animer(cadre, [{ clipPath: avantCoupe }, { clipPath: apresCoupe }], VOL, COURBE);
    const vol = animer(this.#piste, [etape(avant), etape(arrivee)], VOL, COURBE);
    if (arrivee) {
      this.#piste.style.transform = etape(arrivee).transform;
      this.#piste.style.opacity = String(etape(arrivee).opacity);
      cadre.style.clipPath = apresCoupe;
      void vol.fini.then(() => this.#piste.style.opacity = "");
    }
    return vol;
  }

  /** Transformation qui pose le plein écran exactement sur une vignette. */
  #cadrer(vignette: Vignette): Cadrage {
    const r = vignette.getBoundingClientRect(), [w, h] = this.#taille();
    const s = Math.max(r.width / w, r.height / h);
    return {
      transform: `translate3d(${r.left + r.width / 2 - innerWidth / 2}px, ${r.top + r.height / 2 - this.#hauteur / 2}px, 0) scale(${s})`,
      coupe: this.#coupe(r.width / s / w, r.height / s / h),
    };
  }

  /** Taille à l'écran du souvenir courant. */
  #taille(): [number, number] {
    const [l, h] = this.#courante?.taille ?? [9, 16], s = Math.min(innerWidth / l, this.#hauteur / h);
    return [l * s, h * s];
  }

  /** Découpe centrée, en part de la photo affichée. */
  #coupe(pl: number, ph: number, rayon = 0): string {
    const [w, h] = this.#taille();
    return `inset(${((this.#hauteur - h * ph) / 2).toFixed(1)}px ${((innerWidth - w * pl) / 2).toFixed(1)}px round ${rayon}px)`;
  }

  /** Prépare la vignette d'arrivée derrière le voile noir, et la masque le temps du vol. */
  #viser(): Vignette | null {
    const c = this.reglages.trouverCase(this.#i);
    this.#cacher(c);
    return c;
  }

  #cacher(c: Vignette | null): void {
    this.#cible?.classList.remove("envolee");
    this.#cible = c;
    c?.classList.add("envolee");
  }

  #retenirFocus(e: KeyboardEvent): void {
    const b = [...this.#el.querySelectorAll<HTMLElement>("button:enabled")].filter(x => x.offsetParent);
    const k = b.findIndex(x => x === document.activeElement) + (e.shiftKey ? -1 : 1);
    e.preventDefault();
    b.at(k % b.length)?.focus();
  }

  // ---------- Navigation ----------

  /** Affiche le souvenir i. Renvoie une promesse tenue dès que son aperçu est prêt à l'écran. */
  #placer(i: number, apercu?: Blob): Promise<void> | undefined {
    const s = this.#souvenirs[i];
    if (!s) return undefined;
    this.#i = i;
    for (const [k, v] of this.#vues) if (Math.abs(k - i) > 2) { this.#retirer(v); this.#vues.delete(k); }
    let pret: Promise<void> | undefined;
    for (const k of [i, i + 1, i - 1]) {
      const souvenir = this.#souvenirs[k];
      if (!souvenir || this.#vues.has(k)) continue;
      const v = this.#creer(souvenir, k === i ? apercu : undefined);
      this.#vues.set(k, v);
      if (k === i && apercu) pret = v.apercuPret;
    }
    for (const [k, v] of this.#vues) {
      v.el.style.transform = `translate3d(calc(${(k - i) * 100}% + ${(k - i) * ESPACE}px), 0, 0)`;
      v.el.inert = k !== i;
      v.el.classList.toggle("courante", k === i);
      if (k !== i) v.video?.pause();
    }
    $("#legende strong").textContent = jour.format(s.quand);
    $("#legende span").textContent = heure.format(s.quand);
    $<HTMLButtonElement>("#precedent").disabled = i === 0;
    $<HTMLButtonElement>("#suivant").disabled = i === this.#souvenirs.length - 1;
    $(".avancee").hidden = s.type !== "video";
    this.#suivreVideo(null);
    void this.#activer(i, s);
    return pret;
  }

  async #activer(i: number, s: Souvenir): Promise<void> {
    this.#partage.disabled = this.#enregistrement.disabled = !this.#fichiers.has(s.fichier);
    await this.#charger(i);
    if (this.#i !== i || !this.ouverte) return;
    this.#lire();
    // Les voisins sont chargés d'avance, pour que le glissement soit immédiat.
    await this.#charger(i + 1);
    if (this.#i === i && this.ouverte) void this.#charger(i - 1);
  }

  /** Passe au souvenir voisin en gardant l'élan du doigt. */
  #aller(pas: number, vitesse?: Point): void {
    if (!this.ouverte) return;
    this.#envol?.finish();
    const { x } = this.#saisir(), largeur = innerWidth + ESPACE;
    if (this.#souvenirs[this.#i + pas]) {
      void this.#placer(this.#i + pas);
      // Tout est recalé d'un cran dans la même image : à l'œil, rien n'a bougé.
      this.#poser({ x: Math.max(-2 * largeur, Math.min(2 * largeur, x + pas * largeur)), y: 0 });
    }
    this.#relacher(vitesse);
  }

  // ---------- Contenu ----------

  #creer(souvenir: Souvenir, apercu?: Blob): Vue {
    const el = document.createElement("div"), cadre = document.createElement("div"), barre = document.createElement("i");
    el.className = "vue";
    cadre.className = "cadre";
    barre.className = "charge";
    el.append(cadre, barre);
    const v: Vue = {
      el, cadre, barre, souvenir, arret: new AbortController(), adresses: [], taille: [9, 16],
      image: null, apercuPret: Promise.resolve(), message: null, video: null, charge: null, complet: false,
    };
    v.apercuPret = this.#apercevoir(v, apercu).catch(() => {});
    this.#piste.append(el);
    return v;
  }

  async #apercevoir(v: Vue, apercu?: Blob): Promise<void> {
    const blob = apercu ?? (this.#source && await miniatureDe(v.souvenir, this.#source, v.arret.signal));
    if (!blob || v.arret.signal.aborted) return;
    const img = this.#image(blob, v);
    img.className = "apercu";
    await img.decode();
    if (v.complet) return;
    v.taille = [img.naturalWidth, img.naturalHeight];
    v.image = img;
    v.cadre.prepend(img);
  }

  #retirer(v: Vue): void {
    v.arret.abort();
    v.video?.pause();
    v.adresses.forEach(a => URL.revokeObjectURL(a));
    v.el.remove();
  }

  #adresse(blob: Blob, v: Vue): string {
    const a = URL.createObjectURL(blob);
    v.adresses.push(a);
    return a;
  }

  #image(blob: Blob, v: Vue): HTMLImageElement {
    const img = new Image();
    img.alt = "";
    img.src = this.#adresse(blob, v);
    return img;
  }

  #charger(k: number): Promise<void> {
    const v = this.#vues.get(k);
    if (!v) return Promise.resolve();
    return v.charge ??= this.#remplir(v).catch((e: unknown) => {
      v.charge = null;
      if (v.arret.signal.aborted) return;
      const p = document.createElement("p");
      p.textContent = e instanceof TypeError ? "Pas de connexion internet. Touche l'écran pour réessayer."
        : e instanceof Error ? e.message : "Ce souvenir n'a pas pu être chargé.";
      v.message?.remove();
      v.message = p;
      v.el.append(p);
    });
  }

  async #remplir(v: Vue): Promise<void> {
    const { souvenir: s, barre } = v;
    v.message?.remove();
    v.message = null;
    if (!this.#source) return;
    let f = this.#fichiers.get(s.fichier);
    if (!f) {
      const blob = await this.#source.fichier(s.fichier, { signal: v.arret.signal, progres: p => { barre.style.transform = `scaleX(${p})`; } });
      const ext = s.fichier.split(".").pop() ?? "";
      f = { blob: new Blob([blob], { type: TYPES[ext] ?? blob.type }), ext };
    }
    this.#fichiers.delete(s.fichier);
    this.#fichiers.set(s.fichier, f);
    const [ancien] = this.#fichiers.keys();
    if (ancien && this.#fichiers.size > GARDES) this.#fichiers.delete(ancien);
    if (this.#souvenirs[this.#i] === s) this.#partage.disabled = this.#enregistrement.disabled = false;

    const media = s.type === "video" ? await this.#preparerVideo(f.blob, v) : await this.#preparerPhoto(f.blob, v);
    // On n'ajoute rien de lourd à l'écran pendant que la photo s'envole.
    await this.#vol;
    if (v.arret.signal.aborted) return;
    v.complet = true;
    barre.remove();
    v.cadre.append(media);
    if (v.video) v.el.insertAdjacentHTML("beforeend", PAUSE);
    // La version nette apparaît en fondu par-dessus l'aperçu.
    animer(media, [{ opacity: 0 }, { opacity: 1 }], 180, "ease-out").fini.then(() => v.image?.remove());
  }

  async #preparerPhoto(blob: Blob, v: Vue): Promise<HTMLImageElement> {
    const img = this.#image(blob, v);
    try { await img.decode(); } catch { throw new Error("Cette photo est abîmée et ne peut pas être affichée."); }
    v.taille = [img.naturalWidth, img.naturalHeight];
    return img;
  }

  async #preparerVideo(blob: Blob, v: Vue): Promise<HTMLVideoElement> {
    const video = document.createElement("video");
    video.playsInline = video.loop = true;
    video.preload = "auto";
    await new Promise<void>((ok, non) => {
      video.onloadeddata = () => ok();
      video.onerror = () => non(new Error("Cette vidéo ne peut pas être lue ici. Tu peux quand même l'enregistrer."));
      video.src = this.#adresse(blob, v);
    });
    v.taille = [video.videoWidth, video.videoHeight];
    return v.video = video;
  }

  #lire(): void {
    const v = this.#courante, video = v?.video;
    if (!video) return;
    video.currentTime = 0;
    v.el.classList.remove("arret");
    this.#suivreVideo(video);
    // Si le navigateur refuse le son, on montre le bouton lecture.
    video.play().catch(() => { if (this.#courante === v && video.paused) v.el.classList.add("arret"); });
  }

  /** Barre de progression continue, recalée sur la vidéo quand c'est nécessaire. */
  #suivreVideo(video: HTMLVideoElement | null): void {
    this.#suivi?.abort();
    const barre = $(".avancee i");
    barre.getAnimations().forEach(a => a.cancel());
    if (!video || !(video.duration > 0) || video.duration === Infinity) return;
    this.#suivi = new AbortController();
    const a = barre.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: video.duration * 1000, iterations: Infinity });
    a.pause();
    const caler = () => {
      const ms = video.currentTime * 1000;
      if (Math.abs(Number(a.currentTime ?? 0) % (video.duration * 1000) - ms) > 120) a.currentTime = ms;
      if (video.paused || video.readyState < 3) a.pause(); else a.play();
    };
    const { signal } = this.#suivi;
    for (const n of ["playing", "pause", "waiting", "seeked", "timeupdate"]) video.addEventListener(n, caler, { signal });
  }

  #toucher(): void {
    const v = this.#courante;
    if (!v) return;
    if (v.message && !v.charge) void this.#activer(this.#i, v.souvenir);
    else if (!v.video) this.#el.classList.toggle("nu");
    else if (v.video.paused) { v.video.play().catch(() => {}); v.el.classList.remove("arret"); }
    else { v.video.pause(); v.el.classList.add("arret"); }
  }

  // ---------- Mouvement ----------

  #poser(p: Point): void {
    this.#position = p;
    this.#piste.style.transform = p.x || p.y ? transforme(p) : "";
    this.#voile.style.opacity = p.y > 0 ? String(voile(p)) : "";
  }

  /** Arrête le mouvement en cours là où il en est, pour que le doigt le reprenne. */
  #saisir(): Point {
    if (this.#retour) {
      const { points, piste, autres } = this.#retour;
      this.#retour = null;
      this.#poser(lirePoint(points, Number(piste.currentTime ?? 0)));
      [piste, ...autres].forEach(a => a.cancel());
    }
    return this.#position;
  }

  /** Laisse filer jusqu'à la position de repos, avec l'élan du doigt. */
  #relacher(vitesse = REPOS): void {
    const p = this.#saisir();
    this.#poser(REPOS);
    const finir = () => {
      this.#el.classList.remove("seul");
      if (this.#courante) this.#courante.cadre.style.clipPath = "";
      this.#cacher(null);
    };
    if (Math.hypot(p.x, p.y) < .5) return finir();
    const points = ressort(p, vitesse), duree = dureeDe(points);
    const piste = animer(this.#piste, points.map(q => ({ transform: transforme(q) })), duree);
    const autres = p.y > 0 ? [animer(this.#voile, points.map(q => ({ opacity: voile(q) })), duree)] : [];
    const retour = this.#retour = { points, piste, autres };
    void piste.fini.then(() => { if (this.#retour === retour) { this.#retour = null; finir(); } });
  }

  #gestes(): void {
    // Sur tout l'écran, pas sur la photo : on peut la rattraper même pendant qu'elle vole.
    let g: Geste | null = null;
    this.#el.addEventListener("pointerdown", e => {
      if (g || !this.ouverte || e.button || (e.target as Element).closest("button")) return;
      this.#envol?.finish();
      const bouge = !!this.#retour, depart = this.#saisir();
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, depart, bouge, axe: bouge && !depart.y ? "x" : null, vitesse: new Vitesse() };
      g.vitesse.noter(e);
      this.#el.setPointerCapture(e.pointerId);
    });
    this.#el.addEventListener("pointermove", e => {
      if (!g || e.pointerId !== g.id || !this.ouverte) return;
      g.vitesse.noter(e);
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.axe && Math.hypot(dx, dy) > 8) {
        g.axe = Math.abs(dx) >= Math.abs(dy) && !g.depart.y ? "x" : "y";
        // On repart d'ici : pas de saut de 8 px au début du glissement.
        Object.assign(g, { x: e.clientX, y: e.clientY });
        if (g.axe === "y") {
          this.#viser();
          this.#el.classList.add("seul", "tire");
          if (this.#courante) this.#courante.cadre.style.clipPath = this.#coupe(1, 1, 18);
        }
        return;
      }
      if (g.axe === "x") {
        const x = g.depart.x + dx, bord = !this.#souvenirs[this.#i - Math.sign(x)];
        this.#poser({ x: bord ? x / 3 : x, y: 0 });
      } else if (g.axe === "y") {
        const y = g.depart.y + dy;
        this.#poser({ x: g.depart.x + dx, y: y > 0 ? y : y / 4 });
      }
    });
    const fin = (e: PointerEvent): void => {
      if (!g || e.pointerId !== g.id) return;
      const { axe, bouge, vitesse } = g, doigt = e.clientX - g.x, v = vitesse.lire(e.timeStamp), { x, y } = this.#position;
      g = null;
      this.#el.classList.remove("tire");
      if (!this.ouverte) return;
      if (e.type === "pointercancel") return this.#relacher();
      if (!axe) return bouge ? this.#relacher() : this.#toucher();
      if (axe === "x") {
        // Un coup de doigt rapide suffit, même si la photo précédente glisse encore.
        const elan = Math.abs(v.x) > .35 && v.x * (bouge ? doigt : x) > 0;
        const sens = elan ? Math.sign(v.x) : Math.abs(x) > innerWidth * .45 ? Math.sign(x) : 0;
        return sens ? this.#aller(-sens, v) : this.#relacher(v);
      }
      // Où irait la photo si on la laissait filer ? C'est ce qui décide de fermer ou non.
      if (y > 0 && y + v.y * 180 > innerHeight * .2) return this.demanderFermeture();
      this.#relacher(v);
    };
    this.#el.addEventListener("pointerup", fin);
    this.#el.addEventListener("pointercancel", fin);
  }

  // ---------- Partager, enregistrer ----------

  #fichierCourant(): File | null {
    const s = this.#souvenirs[this.#i], f = s && this.#fichiers.get(s.fichier);
    if (!s || !f) return null;
    const d = s.quand, z = (n: number) => String(n).padStart(2, "0");
    const nom = `souvenir-${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}-${z(d.getHours())}h${z(d.getMinutes())}.${f.ext}`;
    return new File([f.blob], nom, { type: f.blob.type });
  }

  async #partager(): Promise<void> {
    const file = this.#fichierCourant();
    if (!file) return;
    if (!navigator.canShare?.({ files: [file] })) return this.reglages.annoncer("Le partage marche seulement dans l'appli installée sur le téléphone.");
    try { await navigator.share({ files: [file] }); }
    catch (e) { if (!(e instanceof DOMException && e.name === "AbortError")) this.reglages.annoncer("Le partage n'a pas marché. Essaie « Enregistrer »."); }
  }

  #enregistrer(): void {
    if (CONFIG.demo) return this.reglages.annoncer("L'enregistrement marche dans l'appli installée, pas dans cet aperçu.");
    const file = this.#fichierCourant();
    if (!file) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    this.reglages.annoncer("Enregistré dans tes téléchargements.");
  }
}
