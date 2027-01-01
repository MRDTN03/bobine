import type { Connexion } from "./connexion";
import { lireIndex, type LigneIndex, type OptionsLecture, type Source } from "./types";

// Lecture du dossier MesMemories sur Google Drive.
// Drive ne connaît que des identifiants : chaque dossier est listé une seule fois, au moment
// où l'on en a besoin, puis la liste est gardée sur le téléphone.
const API = "https://www.googleapis.com/drive/v3/";
const DOSSIER = "application/vnd.google-apps.folder";
const pause = (ms: number) => new Promise(ok => setTimeout(ok, ms));

interface FichierDrive { id: string; name: string }
type Liste = Map<string, string>; // nom > identifiant

class ErreurDrive extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export class Drive implements Source {
  nom = "Google Drive";
  #listes = new Map<string, Promise<Liste>>();
  #file: (() => void)[] = [];
  #actifs = 0;

  constructor(private readonly connexion: Connexion, private readonly dossier: string) {}

  // ---------- Appels à Google ----------

  async #appel(url: string, signal?: AbortSignal): Promise<Response> {
    for (let essai = 0; ; essai++) {
      const jeton = await this.connexion.jeton(signal);
      signal?.throwIfAborted();
      const r = await fetch(url, { signal: signal ?? null, headers: { Authorization: "Bearer " + jeton } });
      if (r.ok) return r;
      if (r.status === 401) { this.connexion.invalider(jeton); if (essai < 4) continue; }
      const raison: string = (await r.json().catch(() => null))?.error?.errors?.[0]?.reason ?? "";
      if ((r.status === 429 || r.status >= 500 || /rateLimit/i.test(raison)) && essai < 4) {
        await pause(2 ** essai * 500 + Math.random() * 400);
        continue;
      }
      const texte = raison === "accessNotConfigured"
        ? "L'API Google Drive n'est pas encore activée dans Google Cloud (étape 5 du guide)."
        : `Google Drive a répondu par une erreur (${r.status} ${raison}).`;
      throw new ErreurDrive(texte, r.status);
    }
  }

  async #lister(q: string, tri?: string): Promise<FichierDrive[]> {
    const fichiers: FichierDrive[] = [];
    let page: string | undefined;
    do {
      const p = new URLSearchParams({ q, pageSize: "1000", fields: "nextPageToken,files(id,name)" });
      if (tri) p.set("orderBy", tri);
      if (page) p.set("pageToken", page);
      const r = await (await this.#appel(API + "files?" + p)).json() as { files: FichierDrive[]; nextPageToken?: string };
      fichiers.push(...r.files);
      page = r.nextPageToken;
    } while (page);
    return fichiers;
  }

  // ---------- Chemin > identifiant ----------

  #enfants(id: string, frais = false): Promise<Liste> {
    let promesse = frais ? undefined : this.#listes.get(id);
    if (!promesse) {
      const lire = async (): Promise<Liste> => {
        const garde = frais ? undefined : await lireCache("liste/" + id);
        if (garde) return new Map(await garde.json());
        const liste = (await this.#lister(`'${id}' in parents and trashed = false`)).map((f): [string, string] => [f.name, f.id]);
        await ecrireCache("liste/" + id, new Blob([JSON.stringify(liste)]));
        return new Map(liste);
      };
      promesse = lire();
      promesse.catch(() => this.#listes.delete(id));
      this.#listes.set(id, promesse);
    }
    return promesse;
  }

  async #racine(): Promise<string> {
    return localStorage.getItem("bobine-racine") ?? this.#chercherRacine();
  }

  /** S'il y a plusieurs dossiers du même nom, le plus récent déjà prêt l'emporte. */
  async #chercherRacine(): Promise<string> {
    const nom = this.dossier.replace(/[\\']/g, "\\$&");
    const trouves = await this.#lister(`name = '${nom}' and mimeType = '${DOSSIER}' and trashed = false`, "createdTime desc");
    for (const d of trouves) {
      if ((await this.#enfants(d.id, true)).has("index.json")) {
        localStorage.setItem("bobine-racine", d.id);
        return d.id;
      }
    }
    throw new Error(trouves.length
      ? `Le dossier « ${this.dossier} » est bien sur Drive, mais index.json n'y est pas encore. L'envoi est-il terminé ?`
      : `Aucun dossier « ${this.dossier} » sur ton Google Drive.`);
  }

  async #identifiant(chemin: string, frais: boolean): Promise<string | null> {
    let id = await this.#racine();
    for (const partie of chemin.split("/")) {
      let suivant = (await this.#enfants(id)).get(partie);
      // Absent de la liste gardée : elle date peut-être d'avant un nouvel envoi.
      if (!suivant && frais) suivant = (await this.#enfants(id, true)).get(partie);
      if (!suivant) return null;
      id = suivant;
    }
    return id;
  }

  async #telecharger(chemin: string, { signal, progres }: OptionsLecture = {}): Promise<Blob> {
    for (const second of [false, true]) {
      const id = await this.#identifiant(chemin, second);
      if (!id) continue;
      try {
        return await lireBlob(await this.#appel(`${API}files/${id}?alt=media`, signal), progres);
      } catch (e) {
        if (!(e instanceof ErreurDrive && e.status === 404) || second) throw e;
        await this.oublierListes(); // fichier remplacé sur Drive : les identifiants ont changé
      }
    }
    throw new Error("Ce fichier n'est pas sur Google Drive. L'envoi est-il terminé ?");
  }

  // ---------- Ce qu'utilise l'appli ----------

  /** Dernier index connu, disponible sans connexion. */
  async indexGarde(): Promise<LigneIndex[] | undefined> {
    const garde = await lireCache("index");
    return garde && lireIndex(await garde.json());
  }

  async index(): Promise<LigneIndex[]> {
    void this.#noterCompte();
    // Le dossier a pu être remplacé sur Drive depuis la dernière fois.
    const avant = localStorage.getItem("bobine-racine"), racine = await this.#chercherRacine();
    if (avant && avant !== racine) {
      await this.oublierListes();
      localStorage.setItem("bobine-racine", racine);
    }
    const blob = await this.#telecharger("index.json");
    const index = lireIndex(JSON.parse(await blob.text()));
    await ecrireCache("index", blob);
    return index;
  }

  fichier(chemin: string, options?: OptionsLecture): Promise<Blob> { return this.#telecharger(chemin, options); }

  async miniature(chemin: string, options?: OptionsLecture): Promise<Blob> {
    const garde = await lireCache("mini/" + chemin);
    if (garde) return garde.blob();
    await this.connexion.jeton(options?.signal);
    const blob = await this.#chacunSonTour(() => this.#telecharger(chemin, options), options?.signal);
    await ecrireCache("mini/" + chemin, blob);
    return blob;
  }

  /** Huit vignettes à la fois ; les fichiers complets passent sans attendre. */
  async #chacunSonTour<T>(tache: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (this.#actifs >= 8) await new Promise<void>(ok => this.#file.push(ok)); else this.#actifs++;
    try { signal?.throwIfAborted(); return await tache(); }
    finally { const suivant = this.#file.shift(); if (suivant) suivant(); else this.#actifs--; }
  }

  /** Retient l'adresse du compte sur ce téléphone, pour se reconnecter sans la rechoisir. */
  async #noterCompte(): Promise<void> {
    if (localStorage.getItem("bobine-compte")) return;
    try {
      const r = await (await this.#appel(API + "about?fields=user(emailAddress)")).json() as { user?: { emailAddress?: string } };
      if (r.user?.emailAddress) localStorage.setItem("bobine-compte", r.user.emailAddress);
    } catch {}
  }

  async oublierListes(): Promise<void> {
    this.#listes.clear();
    localStorage.removeItem("bobine-racine");
    const cache = await caches.open(CACHE);
    for (const cle of await cache.keys()) if (cle.url.includes("/_local/liste/")) await cache.delete(cle);
  }

  async oublier(): Promise<void> {
    this.#listes.clear();
    localStorage.removeItem("bobine-racine");
    await caches.delete(CACHE);
  }
}

// ---------- Mémoire du téléphone ----------

const CACHE = "bobine-souvenirs";
const adresse = (cle: string) => new URL("_local/" + cle, location.origin + location.pathname.replace(/[^/]*$/, "")).href;
const lireCache = async (cle: string): Promise<Response | undefined> => (await caches.open(CACHE)).match(adresse(cle));
async function ecrireCache(cle: string, blob: Blob): Promise<void> {
  // Téléphone plein : tant pis, l'appli marche aussi sans mémoire.
  try { await (await caches.open(CACHE)).put(adresse(cle), new Response(blob)); } catch {}
}

async function lireBlob(reponse: Response, progres?: (part: number) => void): Promise<Blob> {
  const total = Number(reponse.headers.get("Content-Length"));
  if (!progres || !total || !reponse.body) return reponse.blob();
  const morceaux: BlobPart[] = [], lecteur = reponse.body.getReader();
  for (let recu = 0; ;) {
    const { done, value } = await lecteur.read();
    if (done) return new Blob(morceaux, { type: reponse.headers.get("Content-Type") ?? "" });
    morceaux.push(value);
    progres(Math.min(1, (recu += value.length) / total));
  }
}
