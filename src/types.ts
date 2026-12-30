/** Une ligne de index.json, écrite par outils/preparer_memories.py. */
export interface LigneIndex {
  date: string;
  type: "photo" | "video";
  fichier: string;
  miniature: string | null;
  position?: [number, number];
}

export interface Souvenir extends LigneIndex {
  quand: Date;
}

export interface OptionsLecture {
  signal?: AbortSignal;
  progres?: (part: number) => void;
}

/** D'où viennent les souvenirs : Google Drive ou les images de test. */
export interface Source {
  readonly nom: string;
  index(): Promise<LigneIndex[]>;
  /** Dernier index connu, lisible sans connexion. */
  indexGarde?(): Promise<LigneIndex[] | undefined>;
  fichier(chemin: string, options?: OptionsLecture): Promise<Blob>;
  miniature(chemin: string, options?: OptionsLecture): Promise<Blob>;
}

/** Case de la grille. */
export interface Vignette extends HTMLButtonElement {
  apercu?: Blob;
}

/** Cherche un élément qui doit exister dans la page. */
export function $<T extends Element = HTMLElement>(selecteur: string, dans: ParentNode = document): T {
  const e = dans.querySelector<T>(selecteur);
  if (!e) throw new Error("Élément absent de la page : " + selecteur);
  return e;
}

/** index.json vient de l'extérieur : on ne garde que les lignes utilisables. */
export function lireIndex(brut: unknown): LigneIndex[] {
  if (!Array.isArray(brut)) throw new Error("index.json n'a pas le format attendu.");
  return brut.filter((l): l is LigneIndex =>
    typeof l === "object" && l !== null && typeof l.fichier === "string" && (l.type === "photo" || l.type === "video") &&
    !Number.isNaN(Date.parse(l.date)) && (l.miniature === null || typeof l.miniature === "string"));
}
