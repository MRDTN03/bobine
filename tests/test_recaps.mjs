// Teste le choix des récaps, sans navigateur. Lancer : node tests/test_recaps.mjs
process.env.TZ = "Europe/Paris";
import assert from "assert/strict"; import { buildSync } from "esbuild";
const code = buildSync({ entryPoints: [new URL("../src/recaps.ts", import.meta.url).pathname], bundle: true, format: "esm", write: false }).outputFiles[0].text;
const { moments, rayons, retour } = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
const s = (date, type = "photo") => ({ date, type, fichier: date, miniature: "m" + date, quand: new Date(date) }), liste = d => d.map(x => s(x)).sort((a, b) => b.quand - a.quand);
const heures = (jour, ...h) => h.map(x => `${jour}T${String(x).padStart(2, "0")}:00:00`);
const titres = l => moments(l).map(r => r.titre), calme = Array.from({ length: 40 }, (_, k) => `2025-${String(1 + k % 5).padStart(2, "0")}-${String(1 + k % 27).padStart(2, "0")}T12:00:00`);

assert.deepEqual(rayons([]), []); assert.equal(retour([], new Date("2026-12-31")), null); assert.deepEqual(rayons(liste(["2026-01-01T10:00"])), []);
assert.deepEqual(titres(liste([...calme, ...heures("2026-08-14", 19, 21, 22, 23), "2026-08-15T03:00:00"])), ["Soirée du 14 août"], "3 h du matin compte pour la veille");
assert.deepEqual(titres(liste([...calme, ...heures("2026-08-14", 19, 21), ...heures("2026-08-16", 11, 12)])), ["Week-end du 15 août"]);
assert.deepEqual(titres(liste([...calme, ...heures("2026-07-30", 10, 11), ...heures("2026-07-31", 9, 10), ...heures("2026-08-02", 9, 10)])), ["Du 30 juillet au 2 août"]);
assert.deepEqual(titres(liste([...calme, ...heures("2026-10-25", 6, 7, 9, 12, 14)])), ["Journée du 25 octobre"], "changement d'heure");
const r = retour(liste([...heures("2025-12-30", 9, 10, 11), ...heures("2024-12-31", 1, 2, 3, 4)]), new Date("2026-12-31T09:00")); assert.equal(r.titre, "Il y a un an"); assert.equal(r.souvenirs[0].date, "2025-12-30T09:00:00");
assert.equal(retour(liste(heures("2024-02-29", 9, 10, 11)), new Date("2026-02-28T12:00")).titre, "Il y a 2 ans");
const hiver = rayons(liste([...heures("2025-12-30", 9, 10), ...heures("2026-02-03", 9, 10)])).find(x => x.nom === "Saisons").recaps; assert.deepEqual(hiver.map(x => x.titre), ["Hiver 2025-26"]);
// Beaucoup de souvenirs tous les jours : peu de récaps, courts, et vite calculés.
let g = 7; const hasard = () => (g = g * 16807 % 2147483647) / 2147483647, gros = liste(Array.from({ length: 30000 }, () => new Date(Date.UTC(2018, 0, 1) + hasard() ** .8 * 3200 * 86400000).toISOString()));
const t0 = performance.now(), tout = rayons(gros); console.log(`30 000 souvenirs : ${Math.round(performance.now() - t0)} ms,`, tout.map(x => `${x.nom} ${x.recaps.length}`).join(", "));
for (const x of tout) { assert.ok(x.recaps.length <= 40); for (const c of x.recaps) { assert.ok(c.souvenirs.length <= 30); assert.ok(c.souvenirs.every((e, k, a) => !k || e.quand >= a[k - 1].quand)); assert.equal(new Set(c.souvenirs).size, c.souvenirs.length); } }
assert.equal(moments([..."abcd"].map((_, k) => s(`2026-05-01T1${k}:00`, "video"))).length, 1, "que des vidéos : la miniature sert de couverture");
console.log("ok     récaps");
