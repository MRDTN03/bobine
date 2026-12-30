import { lireIndex, type OptionsLecture, type Source } from "./types";

// Souvenirs de test, livrés avec l'appli. Même interface que Drive (voir drive.js).
export class Demo implements Source {
  nom = "Images de test";
  async index() {
    return lireIndex(await (await fetch("demo/index.json")).json());
  }
  async fichier(chemin: string, { signal }: OptionsLecture = {}) {
    const r = await fetch("demo/" + chemin, signal ? { signal } : {});
    if (!r.ok) throw new Error("Image de test introuvable");
    return r.blob();
  }
  miniature(chemin: string, options?: OptionsLecture) {
    return this.fichier(chemin, options);
  }
}
