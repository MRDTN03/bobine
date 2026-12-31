import type { Souvenir } from "./types";

// Fabrique les récaps à partir des dates seulement. Aucun calcul en ligne : rien ne sort du téléphone.
export interface Recap {
  titre: string;
  detail: string;
  /** Du plus ancien au plus récent, comme une histoire. */
  souvenirs: Souvenir[];
  couverture: Souvenir;
}
export interface Rayon { nom: "Moments forts" | "Saisons" | "Années"; recaps: Recap[] }

const JOUR = 86400000, LONGUEUR = 30, MOMENTS = 24;
const SAISONS = ["Hiver", "Printemps", "Été", "Automne"];
const jourMois = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long" });
const accord = (n: number) => `${n} souvenir${n > 1 ? "s" : ""}`;

/** Jour vécu : une photo prise à 3 h du matin appartient à la soirée de la veille. */
function jourVecu(d: Date): number {
  const v = new Date(d.getTime() - 5 * 3600000);
  return Math.round(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate()) / JOUR);
}
const enDate = (jour: number) => { const d = new Date(jour * JOUR); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12); };

/** Garde au plus LONGUEUR souvenirs, bien répartis du début à la fin. */
function repartir(liste: Souvenir[]): Souvenir[] {
  if (liste.length <= LONGUEUR) return liste;
  return Array.from({ length: LONGUEUR }, (_, k) => liste[Math.round(k * (liste.length - 1) / (LONGUEUR - 1))]).filter(s => s !== undefined);
}

/** `ou` : à quel endroit de l'histoire prendre la couverture (0 = début, 1 = fin). */
function creer(titre: string, detail: string, recents: Souvenir[], ou: number): Recap | null {
  const souvenirs = repartir(recents.toReversed());
  const photos = souvenirs.filter(s => s.type === "photo");
  const choix = photos.length ? photos : souvenirs.filter(s => s.miniature);
  const couverture = choix[Math.min(choix.length - 1, Math.floor(choix.length * ou))];
  return couverture ? { titre, detail, souvenirs, couverture } : null;
}

function grouper(souvenirs: Souvenir[], cle: (s: Souvenir) => string): Map<string, Souvenir[]> {
  const groupes = new Map<string, Souvenir[]>();
  for (const s of souvenirs) {
    const c = cle(s), g = groupes.get(c);
    if (g) g.push(s); else groupes.set(c, [s]);
  }
  return groupes;
}

/** « Il y a un an » : les mêmes jours (à trois jours près), l'année la plus proche d'abord. */
export function retour(souvenirs: Souvenir[], maintenant: Date): Recap | null {
  const premiere = souvenirs.at(-1)?.quand.getFullYear() ?? maintenant.getFullYear();
  for (let ans = 1; maintenant.getFullYear() - ans >= premiere; ans++) {
    const centre = new Date(maintenant.getFullYear() - ans, maintenant.getMonth(), maintenant.getDate(), 12).getTime();
    const trouves = souvenirs.filter(s => Math.abs(s.quand.getTime() - centre) <= 3.5 * JOUR);
    if (trouves.length >= 3) return creer(ans === 1 ? "Il y a un an" : `Il y a ${ans} ans`, `Autour du ${jourMois.format(centre)} · ${accord(trouves.length)}`, trouves, .5);
  }
  return null;
}

/** Les jours où tu as pris bien plus de photos que d'habitude, regroupés quand ils se suivent. */
export function moments(souvenirs: Souvenir[]): Recap[] {
  const jours = new Map<number, Souvenir[]>();
  for (const s of souvenirs) {
    const j = jourVecu(s.quand), g = jours.get(j);
    if (g) g.push(s); else jours.set(j, [s]);
  }
  const tailles = [...jours.values()].map(l => l.length).sort((a, b) => a - b);
  // Deux fois un jour ordinaire, sans dépasser ce qu'atteignent les 15 % de jours les plus remplis.
  const seuil = Math.max(2, Math.min((tailles[tailles.length >> 1] ?? 0) * 2, tailles[Math.floor(tailles.length * .85)] ?? 0));
  const groupes: { debut: number; fin: number; liste: Souvenir[] }[] = [];
  for (const [j, liste] of jours) { // du plus récent au plus ancien
    if (liste.length < seuil) continue;
    const g = groupes.at(-1);
    if (g && g.debut - j <= 2 && g.fin - j < 16) { g.debut = j; g.liste.push(...liste); }
    else groupes.push({ debut: j, fin: j, liste: [...liste] });
  }
  return groupes.filter(g => g.liste.length >= 4)
    .sort((a, b) => b.liste.length - a.liste.length).slice(0, MOMENTS)
    .sort((a, b) => b.fin - a.fin)
    .map(g => creer(nommer(g.debut, g.fin, g.liste), `${enDate(g.fin).getFullYear()} · ${accord(g.liste.length)}`, g.liste, .5))
    .filter(r => r !== null);
}

function nommer(debut: number, fin: number, liste: Souvenir[]): string {
  const a = enDate(debut), b = enDate(fin);
  if (debut === fin) {
    const nuit = liste.filter(s => s.quand.getHours() >= 19 || s.quand.getHours() < 5).length;
    return (nuit * 2 > liste.length ? "Soirée du " : "Journée du ") + jourMois.format(a);
  }
  // Vendredi, samedi, dimanche : un week-end porte la date de son samedi.
  if (fin - debut <= 2 && [5, 6].includes(a.getDay()) && [6, 0].includes(b.getDay())) return "Week-end du " + jourMois.format(enDate(debut + (6 - a.getDay())));
  return `Du ${a.getMonth() === b.getMonth() ? a.getDate() : jourMois.format(a)} au ${jourMois.format(b)}`;
}

export function rayons(souvenirs: Souvenir[]): Rayon[] {
  const saisons = [...grouper(souvenirs, ({ quand: d }) => {
    const m = d.getMonth(), s = Math.floor((m + 1) % 12 / 3), an = d.getFullYear();
    // L'hiver est à cheval sur deux années.
    return s ? `${SAISONS[s]} ${an}` : m === 11 ? `Hiver ${an}-${String(an + 1).slice(2)}` : `Hiver ${an - 1}-${String(an).slice(2)}`;
  })].filter(([, l]) => l.length >= 4).map(([t, l]) => creer(t, accord(l.length), l, .3));
  const annees = [...grouper(souvenirs, s => String(s.quand.getFullYear()))].filter(([, l]) => l.length >= 4).map(([t, l]) => creer(t, accord(l.length), l, .75));
  const tous: Rayon[] = [
    { nom: "Moments forts", recaps: moments(souvenirs) },
    { nom: "Saisons", recaps: saisons.filter(r => r !== null) },
    { nom: "Années", recaps: annees.filter(r => r !== null) },
  ];
  return tous.filter(r => r.recaps.length);
}
