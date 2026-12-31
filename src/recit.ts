// Lecteur de récap : les souvenirs défilent tout seuls, avec une barre par souvenir en haut.
import { CONFIG } from "./config.js";
import { miniatureDe } from "./grille";
import { animer, Vitesse, type Mouvement } from "./mouvement";
import type { Recap } from "./recaps";
import { $, type Source, type Souvenir } from "./types";

const jour = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const PHOTO = 3500, VIDEO_MAX = 12000, COURBE = "cubic-bezier(.22, .9, .24, 1)";

interface Plan {
  readonly el: HTMLElement;
  readonly arret: AbortController;
  readonly adresses: string[];
  video: HTMLVideoElement | null;
  /** Tenue quand il y a quelque chose à montrer. */
  pret: Promise<void>;
}

export class Recit {
  readonly #el = $("#recit");
  readonly #boite = $("#recit .boite");
  readonly #scene = $("#recit .scene");
  readonly #barres = $("#recit .barres");
  readonly #bouton = $<HTMLButtonElement>("#recit-pause");
  #souvenirs: Souvenir[] = [];
  #source?: Source;
  #plans = new Map<number, Plan>();
  #i = -1;
  #avance: Animation | null = null;
  #zoom: Animation | null = null;
  #pause = false;   // demandée avec le bouton
  #retenu = false;  // doigt posé
  #ouvert = false;
  #historique = false;
  #carte: HTMLElement | null = null;

  constructor(private readonly surChange: (ouvert: boolean) => void) {
    $("#recit-fermer").onclick = () => this.demanderFermeture();
    this.#bouton.onclick = () => { this.#pause = !this.#pause; this.#accorder(); };
    addEventListener("popstate", () => { if (this.#ouvert) void this.#fermer(); });
    document.addEventListener("visibilitychange", () => { if (this.#ouvert) this.#accorder(); });
    addEventListener("keydown", e => {
      if (!this.#ouvert) return;
      if (e.key === "ArrowRight") void this.#aller(this.#i + 1);
      else if (e.key === "ArrowLeft") void this.#aller(this.#i - 1);
      else if (e.key === "Escape") this.demanderFermeture();
    });
    this.#gestes();
  }

  // ---------- Ouvrir et fermer ----------

  ouvrir(recap: Recap, source: Source, carte: HTMLElement): void {
    if (this.#ouvert) return;
    this.#ranger();
    this.#ouvert = true;
    this.#souvenirs = recap.souvenirs;
    this.#source = source;
    this.#carte = carte;
    this.#pause = this.#retenu = false;
    if (!CONFIG.demo) try { history.pushState({ bobine: "recit" }, ""); this.#historique = true; } catch { this.#historique = false; }
    $("#recit-titre").textContent = recap.titre;
    $("#recit-detail").textContent = recap.detail;
    this.#barres.replaceChildren(...recap.souvenirs.map(() => document.createElement("i")));
    this.#el.hidden = false;
    this.surChange(true);
    $("#recit-fermer").focus({ preventScroll: true });
    animer(this.#el, [{ opacity: 0 }, { opacity: 1 }], 160, "ease-out");
    animer(this.#boite, [{ transform: this.#depuisCarte() }, { transform: "none" }], 340, COURBE);
    void this.#aller(0);
  }

  demanderFermeture(): void {
    if (!this.#ouvert) return;
    if (this.#historique) history.back(); else void this.#fermer();
  }

  async #fermer(): Promise<void> {
    this.#ouvert = false;
    this.#avance?.pause();
    this.#plans.get(this.#i)?.video?.pause();
    this.surChange(false);
    const { transform } = getComputedStyle(this.#boite), jeton = this.#carte;
    animer(this.#boite, [{ transform }, { transform: this.#depuisCarte() }], 260, COURBE);
    this.#el.style.opacity = "0";
    await animer(this.#el, [{ opacity: 1 }, { opacity: 0 }], 240, "ease-in").fini;
    if (this.#ouvert) return; // un autre récap a été ouvert entre-temps
    this.#ranger();
    jeton?.focus({ preventScroll: true });
  }

  #ranger(): void {
    this.#el.getAnimations({ subtree: true }).forEach(a => a.cancel());
    this.#el.hidden = true;
    this.#el.style.opacity = this.#boite.style.transform = "";
    this.#el.classList.remove("retenu");
    this.#plans.forEach(p => this.#retirer(p));
    this.#plans.clear();
    this.#avance = this.#zoom = null;
    this.#i = -1;
  }

  /** Petite version du lecteur, posée sur la carte touchée. */
  #depuisCarte(): string {
    if (!this.#carte?.isConnected) return "scale(.9)";
    const r = this.#carte.getBoundingClientRect();
    return `translate3d(${r.left + r.width / 2 - innerWidth / 2}px, ${r.top + r.height / 2 - innerHeight / 2}px, 0) scale(${Math.min(1, r.width / innerWidth, r.height / innerHeight)})`;
  }

  // ---------- Lecture ----------

  async #aller(i: number): Promise<void> {
    if (!this.#ouvert) return;
    if (i >= this.#souvenirs.length) return this.demanderFermeture();
    i = Math.max(0, i);
    const s = this.#souvenirs[i];
    if (!s) return;
    const ancien = this.#plans.get(this.#i);
    ancien?.video?.pause();
    this.#avance?.cancel();
    this.#zoom?.cancel();
    this.#avance = this.#zoom = null;
    this.#i = i;
    [...this.#barres.children].forEach((b, k) => { b.classList.toggle("faite", k < i); });
    $("#recit-date").textContent = jour.format(s.quand);
    this.#el.classList.toggle("debut", i === 0);
    for (const [k, p] of this.#plans) if (p !== ancien && (k < i - 1 || k > i + 2)) { this.#retirer(p); this.#plans.delete(k); }

    const plan = this.#preparer(i, s);
    await plan.pret;
    if (this.#i !== i || !this.#ouvert) return;
    this.#scene.append(plan.el); // au-dessus du précédent
    if (ancien && ancien !== plan) void animer(plan.el, [{ opacity: 0 }, { opacity: 1 }], 220, "ease-out").fini.then(() => { if (this.#i === i) for (const e of [...this.#scene.children]) if (e !== plan.el) e.remove(); });
    this.#lancer(i, plan);
    for (const k of [i + 1, i + 2]) { const suivant = this.#souvenirs[k]; if (suivant) await this.#preparer(k, suivant).pret; if (this.#i !== i) return; }
  }

  #lancer(i: number, plan: Plan): void {
    const barre = this.#barres.children[i];
    if (!barre) return;
    const { video } = plan, duree = video && video.duration > 0 && video.duration < Infinity ? Math.min(VIDEO_MAX, video.duration * 1000) : PHOTO;
    const avance = this.#avance = barre.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: duree, pseudoElement: "::after", fill: "both" });
    avance.onfinish = () => { if (this.#avance === avance) void this.#aller(i + 1); };
    if (video) {
      video.currentTime = 0;
      // La barre attend la vidéo si elle n'est pas prête.
      video.onwaiting = () => { if (this.#avance === avance) avance.pause(); };
      video.onplaying = () => { if (this.#avance === avance && !this.#arrete) avance.play(); };
    } else {
      const m: Mouvement = animer(plan.el, [{ scale: "1" }, { scale: "1.045" }], duree + 400);
      this.#zoom = m;
    }
    this.#accorder();
  }

  get #arrete(): boolean { return this.#pause || this.#retenu || document.hidden; }

  /** Met tout en pause, ou relance tout, d'un seul coup. */
  #accorder(): void {
    const arret = this.#arrete, video = this.#plans.get(this.#i)?.video;
    this.#el.classList.toggle("arrete", this.#pause);
    this.#bouton.ariaLabel = this.#pause ? "Reprendre" : "Pause";
    if (this.#avance?.playState !== "finished") { if (arret) this.#avance?.pause(); else this.#avance?.play(); }
    if (arret) this.#zoom?.pause(); else if (this.#zoom?.playState === "paused") this.#zoom.play();
    if (!video?.isConnected) return;
    if (arret) video.pause();
    // Si le son est refusé, on joue la vidéo en silence plutôt que de bloquer.
    else video.play().catch(() => { if (this.#arrete) return; video.muted = true; video.play().catch(() => {}); });
  }

  #preparer(i: number, s: Souvenir): Plan {
    const deja = this.#plans.get(i);
    if (deja) return deja;
    const el = document.createElement("div");
    el.className = "plan";
    const p: Plan = { el, arret: new AbortController(), adresses: [], video: null, pret: Promise.resolve() };
    p.pret = this.#remplir(p, s).catch(() => {});
    this.#plans.set(i, p);
    return p;
  }

  async #remplir(p: Plan, s: Souvenir): Promise<void> {
    const source = this.#source, { signal } = p.arret;
    if (!source) return;
    const adresse = (b: Blob) => { const a = URL.createObjectURL(b); p.adresses.push(a); return a; };
    const image = async (b: Blob) => { const img = new Image(); img.alt = ""; img.src = adresse(b); await img.decode(); if (!signal.aborted) p.el.append(img); };
    const apercu = Promise.resolve(miniatureDe(s, source, signal)).then(b => b ? image(b) : undefined).catch(() => {});
    const complet = (async () => {
      const blob = await source.fichier(s.fichier, { signal });
      await apercu;
      if (s.type === "photo") return image(blob);
      const v = document.createElement("video");
      v.playsInline = true;
      v.loop = true; // la barre décide de la fin
      v.preload = "auto";
      await new Promise<void>((ok, non) => { v.onloadeddata = () => ok(); v.onerror = () => non(new Error("vidéo illisible")); v.src = adresse(new Blob([blob], { type: "video/mp4" })); });
      if (signal.aborted) return;
      p.video = v;
      p.el.append(v);
    })();
    // Sans réseau ou si le fichier est abîmé, l'aperçu suffit et le récap continue.
    await complet.catch(() => apercu);
  }

  #retirer(p: Plan): void {
    p.arret.abort();
    p.video?.pause();
    p.el.remove();
    p.adresses.forEach(a => URL.revokeObjectURL(a));
  }

  // ---------- Gestes ----------

  #gestes(): void {
    let g: { id: number; x: number; y: number; t: number; tire: boolean; vitesse: Vitesse; long: number } | null = null;
    this.#el.addEventListener("pointerdown", e => {
      if (g || !this.#ouvert || e.button || (e.target as Element).closest("button")) return;
      this.#el.setPointerCapture(e.pointerId);
      // Doigt posé : tout s'arrête. Au bout d'un instant, les textes s'effacent pour bien voir la photo.
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, tire: false, vitesse: new Vitesse(), long: setTimeout(() => this.#el.classList.add("retenu"), 260) };
      g.vitesse.noter(e);
      this.#retenu = true;
      this.#accorder();
    });
    this.#el.addEventListener("pointermove", e => {
      if (g?.id !== e.pointerId || !this.#ouvert) return;
      g.vitesse.noter(e);
      const dy = e.clientY - g.y;
      if (!g.tire && dy > 10 && dy > Math.abs(e.clientX - g.x)) { g.tire = true; g.y = e.clientY; return; }
      if (g.tire) this.#boite.style.transform = `translate3d(0, ${Math.max(0, dy)}px, 0) scale(${1 - Math.min(.25, Math.max(0, dy) / innerHeight * .4)})`;
    });
    const fin = (e: PointerEvent) => {
      if (g?.id !== e.pointerId) return;
      const { x, y, t, tire, vitesse, long } = g, v = vitesse.lire(e.timeStamp), dx = e.clientX - x;
      g = null;
      clearTimeout(long);
      this.#retenu = false;
      this.#el.classList.remove("retenu");
      if (!this.#ouvert) return;
      if (tire) {
        if (e.type === "pointerup" && e.clientY - y + v.y * 160 > innerHeight * .18) return this.demanderFermeture();
        const { transform } = getComputedStyle(this.#boite);
        this.#boite.style.transform = "";
        animer(this.#boite, [{ transform }, { transform: "none" }], 260, COURBE);
      } else if (e.type === "pointerup") {
        if (Math.abs(dx) > 40) return this.#passer(dx < 0 ? 1 : -1);
        if (e.timeStamp - t < 260) return this.#passer(e.clientX < innerWidth * .33 ? -1 : 1);
      }
      this.#accorder();
    };
    this.#el.addEventListener("pointerup", fin);
    this.#el.addEventListener("pointercancel", fin);
  }

  #passer(pas: number): void {
    this.#pause = false;
    this.#accorder();
    void this.#aller(this.#i + pas);
  }
}
