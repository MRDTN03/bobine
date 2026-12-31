import { CONFIG } from "./config.js";
import { Connexion } from "./connexion";
import { Demo } from "./demo";
import { Drive } from "./drive";
import { Grille } from "./grille";
import { PageRecaps } from "./pagerecaps";
import { Recit } from "./recit";
import { Reglette } from "./reglette";
import { $, type LigneIndex, type Source, type Souvenir } from "./types";
import { Visionneuse } from "./visionneuse";

const connexion = new Connexion(CONFIG.clientId);
const drive = new Drive(connexion, CONFIG.dossier);
const demo = new Demo();
let source: Source = demo, souvenirs: Souvenir[] = [], empreinte = "", minuteur = 0;
let attente: LigneIndex[] | null = null; // nouvel index arrivé pendant le plein écran

function annoncer(texte: string): void {
  $("#annonce").textContent = texte;
  $("#annonce").classList.add("vu");
  clearTimeout(minuteur);
  minuteur = setTimeout(() => $("#annonce").classList.remove("vu"), 3500);
}

const visionneuse = new Visionneuse({
  annoncer,
  trouverCase: i => grille.montrer(i),
  surFermeture() { if (attente) { afficher(attente); attente = null; } },
});
const grille = new Grille($("#grille"), (i, vignette) => {
  // La reconnexion doit partir du toucher lui-même, sinon la fenêtre Google est bloquée.
  if (source === drive && !connexion.valide) void connexion.ouvrir();
  void visionneuse.ouvrir(i, souvenirs, source, vignette);
});
const reglette = new Reglette(() => grille.reperes());
const recit = new Recit(ouvert => { for (const e of ["#galerie", "#onglets"]) $(e).inert = ouvert; $("#recaps").inert = ouvert || !recaps.ouverte; });
const recaps = new PageRecaps((r, carte) => {
  if (source === drive && !connexion.valide) void connexion.ouvrir();
  recit.ouvrir(r, source, carte);
});

// ---------- Onglets ----------

function onglet(versRecaps: boolean): void {
  recaps.montrer(versRecaps);
  $("#galerie").inert = versRecaps;
  $("#onglets").classList.toggle("sur-recaps", versRecaps);
  $("#onglet-souvenirs").ariaCurrent = versRecaps ? null : "page";
  $("#onglet-recaps").ariaCurrent = versRecaps ? "page" : null;
}
$("#onglet-recaps").onclick = () => {
  if (recaps.ouverte) return $("#recaps").scrollTo({ top: 0, behavior: "smooth" });
  if (!CONFIG.demo) history.pushState({ bobine: "recaps" }, "");
  onglet(true);
};
$("#onglet-souvenirs").onclick = () => {
  if (!recaps.ouverte) return scrollTo({ top: 0, behavior: "smooth" });
  if (CONFIG.demo) onglet(false); else history.back();
};
// Le bouton retour d'Android ramène des récaps aux souvenirs.
addEventListener("popstate", e => onglet((e.state as { bobine?: string } | null)?.bobine === "recaps"));

function etat(texte = ""): void {
  $("#etat").hidden = !texte;
  $("#etat").textContent = texte;
}

function afficher(index: LigneIndex[]): void {
  if (visionneuse.ouverte) { attente = index; return; }
  const nouvelle = JSON.stringify(index);
  if (nouvelle === empreinte) return;
  empreinte = nouvelle;
  souvenirs = index.map(s => ({ ...s, quand: new Date(s.date) })).sort((a, b) => b.quand.getTime() - a.quand.getTime());
  const y = scrollY;
  grille.afficher(souvenirs, source);
  scrollTo(0, y);
  reglette.mesurer();
  recaps.donner(souvenirs, source);
  etat(souvenirs.length ? "" : "Aucun souvenir dans index.json.");
}

function ouvrirGalerie(s: Source): void {
  source = s;
  const changer = () => { $("#accueil").hidden = true; $("#galerie").hidden = $("#onglets").hidden = false; };
  // Fondu entre l'accueil et la galerie, là où le navigateur sait le faire.
  if (document.startViewTransition && !$("#accueil").hidden) document.startViewTransition(changer).finished.catch(() => {});
  else changer();
}

async function charger(): Promise<void> {
  if (!souvenirs.length) etat("Chargement de tes souvenirs…");
  try {
    const garde = souvenirs.length ? undefined : await source.indexGarde?.();
    if (garde) afficher(garde);
    afficher(await source.index());
  } catch (e) {
    const texte = e instanceof TypeError ? "Pas de connexion internet." : e instanceof Error ? e.message : "Le chargement a échoué.";
    if (souvenirs.length) annoncer(texte); else etat(texte);
  }
}

function ouvrirDemo(): void {
  ouvrirGalerie(demo);
  void charger();
}

// ---------- Connexion ----------

connexion.addEventListener("connecte", () => {
  $("#reconnexion").hidden = true;
  localStorage.setItem("bobine-ouvert", "1");
  if (source === drive) return;
  ouvrirGalerie(drive);
  void charger();
});
connexion.addEventListener("besoin", () => { $("#reconnexion").hidden = false; });
connexion.addEventListener("echec", e => {
  const texte = String((e as CustomEvent).detail);
  if ($("#accueil").hidden) annoncer(texte); else $("#accueil-message").textContent = texte;
});
$("#reconnexion").onclick = () => void connexion.ouvrir();
$("#connexion").onclick = () => {
  $("#accueil-message").textContent = "";
  if (CONFIG.clientId) void connexion.ouvrir();
  else $("#accueil-message").textContent = "La connexion Google n'est pas encore configurée. Suis le guide, puis reviens ici.";
};
$("#essai").onclick = ouvrirDemo;

// ---------- Menu ----------

const menu = $<HTMLDialogElement>("#menu");
$("#menu-bouton").onclick = () => {
  const videos = souvenirs.filter(s => s.type === "video").length, n = souvenirs.length - videos;
  $("#menu-infos").textContent = `${n} photo${n > 1 ? "s" : ""} et ${videos} vidéo${videos > 1 ? "s" : ""} · ${source.nom}`;
  $("#quitter").textContent = source === drive ? "Se déconnecter et vider le téléphone" : "Quitter les images de test";
  $("#quitter").hidden = CONFIG.demo;
  menu.showModal();
};
menu.onclick = e => { if (e.target === menu) menu.close(); };
$("#fermer-menu").onclick = () => menu.close();
$("#actualiser").onclick = async () => {
  menu.close();
  if (source === drive) {
    if (!connexion.valide) void connexion.ouvrir();
    await drive.oublierListes();
  }
  await charger();
  if (souvenirs.length) annoncer("C'est à jour.");
};
$("#quitter").onclick = async () => {
  if (source === drive) {
    connexion.oublier();
    localStorage.removeItem("bobine-ouvert");
    await drive.oublier();
  }
  location.reload();
};

// ---------- Démarrage ----------

function murDAccueil(): void {
  // Quelques vignettes de test en décor ; l'accueil reste correct si elles manquent.
  demo.index().then(index => {
    const minis = index.filter((_, i) => i !== 2).map(s => s.miniature);
    $(".mur").replaceChildren(...[0, 1, 2, 3].map(c => {
      const col = document.createElement("div");
      for (let k = 0; k < 4; k++) {
        const img = new Image();
        img.alt = "";
        img.src = "demo/" + minis[(c * 5 + k * 3) % minis.length];
        col.append(img);
      }
      return col;
    }));
  }).catch(() => {});
}

// L'appli gère elle-même le défilement : sinon Chrome le remet en arrière pendant qu'une photo se referme.
if (!CONFIG.demo) { history.scrollRestoration = "manual"; history.replaceState(null, ""); }

if (CONFIG.demo) ouvrirDemo();
else {
  if (CONFIG.clientId) connexion.preparer().catch(() => {});
  if (CONFIG.clientId && localStorage.getItem("bobine-ouvert")) { ouvrirGalerie(drive); void charger(); }
  else { $("#accueil").hidden = false; murDAccueil(); }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}
