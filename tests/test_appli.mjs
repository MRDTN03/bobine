// Teste l'appli dans un vrai navigateur, avec un faux Google. Lancer : node tests/test_appli.mjs
import { createServer } from "http"; import { readFile } from "fs/promises"; import { readdirSync, statSync, readFileSync } from "fs";
import { createRequire } from "module"; import { extname, join } from "path"; import assert from "assert/strict";
const { chromium, devices } = createRequire("/")("playwright");
const APP = new URL("../docs/", import.meta.url).pathname, CAPTURES = process.env.CAPTURES;
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".mp4": "video/mp4", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
const serveur = createServer(async (q, r) => { try { let p = new URL(q.url, "http://x").pathname; if (p.endsWith("/")) p += "index.html";
  const b = await readFile(join(APP, p)); r.writeHead(200, { "Content-Type": MIME[extname(p)] ?? "" }); r.end(b); } catch { r.writeHead(404); r.end(); } }).listen(0);
await new Promise(ok => serveur.on("listening", ok));
const URL_ = `http://localhost:${serveur.address().port}/`;
const index = JSON.parse(readFileSync(APP + "demo/index.json"));

// Faux Drive : le dossier demo/, avec des identifiants opaques et des listes en plusieurs pages.
function fauxDrive() {
  const d = { appels: [], jetonsValides: new Set(), absent: false, coupe: false, limite: 1 }, ids = new Map([["racine", ""]]);
  const enfants = p => readdirSync(APP + "demo/" + p).map(n => { const c = p ? p + "/" + n : n, id = "id" + Buffer.from(c).toString("base64url"); ids.set(id, c);
    return { id, name: n, mimeType: statSync(APP + "demo/" + c).isDirectory() ? "application/vnd.google-apps.folder" : "x" }; });
  d.repondre = async route => {
    const q = route.request(), u = new URL(q.url()), cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization" };
    const dire = (status, o) => route.fulfill({ status, headers: cors, json: o });
    if (q.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (d.coupe) return route.abort();
    d.appels.push(decodeURIComponent(u.pathname + u.search).replace(/\+/g, " "));
    if (!d.jetonsValides.has(q.headers().authorization?.slice(7))) return dire(401, { error: { errors: [{ reason: "authError" }] } });
    if (d.limite-- > 0) return dire(403, { error: { errors: [{ reason: "userRateLimitExceeded" }] } });
    if (u.pathname.endsWith("/about")) return dire(200, { user: { emailAddress: "test@example.com" } });
    const f = u.pathname.match(/files\/(.+)$/);
    if (f?.[1] === "vieil-index") return dire(200, index.slice(0, 1)); // reste lisible même à la corbeille
    if (f) return ids.has(f[1]) ? route.fulfill({ status: 200, headers: cors, contentType: "application/octet-stream", body: readFileSync(APP + "demo/" + ids.get(f[1])) }) : dire(404, {});
    const r = u.searchParams.get("q"); assert.match(r, /trashed = false/);
    if (/^name = 'MesMemories'/.test(r)) assert.equal(u.searchParams.get("orderBy"), "createdTime desc");
    if (d.ancien && /^name = /.test(r)) return dire(200, { files: [{ id: "ancien", name: "MesMemories" }] });
    if (r.startsWith("'ancien'")) return dire(200, { files: [{ id: "vieil-index", name: "index.json" }] });
    if (/^name = 'MesMemories'/.test(r)) return dire(200, { files: d.absent ? [] : [{ id: "racine", name: "MesMemories" }] });
    const tout = enfants(ids.get(r.match(/^'(.+?)' in parents/)[1])), n = +(u.searchParams.get("pageToken") ?? 0);
    return dire(200, { files: tout.slice(n, n + 2), nextPageToken: n + 2 < tout.length ? String(n + 2) : undefined });
  };
  return d;
}
const GIS = `window.google={accounts:{oauth2:{hasGrantedAllScopes:()=>true,revoke(){},initTokenClient:c=>({requestAccessToken(o){window.demandes=(window.demandes||[]).concat(o);
  if(!navigator.userActivation.isActive)return c.error_callback({type:"popup_failed_to_open"});
  fetch("https://faux.test/jeton").then(r=>r.text()).then(t=>c.callback({access_token:t,expires_in:3600}))}})}}};`;

const nav = await chromium.launch();
async function telephone({ google = true, sw = "block", options = {} } = {}) {
  const ctx = await nav.newContext({ ...devices["Pixel 7"], timezoneId: "Europe/Paris", locale: "fr-FR", serviceWorkers: sw, acceptDownloads: true, ...options });
  ctx.setDefaultTimeout(7000); const page = await ctx.newPage(), d = fauxDrive(); page.erreurs = []; page.on("pageerror", e => page.erreurs.push(e.message));
  if (google) {
    await ctx.route("**/config.js", r => r.fulfill({ contentType: "text/javascript", body: `export const CONFIG={clientId:"x",dossier:"MesMemories",demo:false}` }));
    await ctx.route("https://accounts.google.com/**", r => r.fulfill({ contentType: "text/javascript", body: GIS }));
    await ctx.route("https://faux.test/**", r => { const t = "jeton" + Math.random(); d.jetonsValides.add(t); r.fulfill({ headers: { "Access-Control-Allow-Origin": "*" }, body: t }); });
    await ctx.route("https://www.googleapis.com/**", d.repondre);
  }
  await page.goto(URL_); return { ctx, page, d };
}
async function glisser(page, dx, dy) { const c = await page.context().newCDPSession(page), x = 206, y = 380, t = (type, x, y) => c.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  await t("touchStart", x, y); for (let k = 1; k <= 8; k++) { await t("touchMove", x + dx * k / 8, y + dy * k / 8); await page.waitForTimeout(12); } await t("touchEnd"); await page.waitForTimeout(400); }
const vignettes = p => p.locator(".case img.pret"), titre = p => p.locator("#legende strong").innerText(), photo = (p, n) => CAPTURES && p.screenshot({ path: `${CAPTURES}/${n}.png` });

const TESTS = {
  async "parcours complet sur Drive"() {
    const { page, d } = await telephone(); await page.waitForTimeout(600); await photo(page, "1-accueil");
    await page.tap("#connexion"); await vignettes(page).nth(5).waitFor(); await page.waitForTimeout(400); await photo(page, "2-grille");
    assert.equal(await page.locator(".mois h2").first().innerText(), "Décembre 2026");
    assert.ok(d.appels.some(a => a.includes("pageToken")), "pagination utilisée");
    assert.equal(await page.locator(".cases").last().locator(".case").count(), 0, "les mois lointains ne sont pas chargés");
    // L'heure est celle de Paris : 31 juillet 22:59 UTC devient le 1er août.
    assert.equal(await page.locator(".mois", { hasText: "Août 2026" }).locator(".cases").evaluate(c => c.bloc.nombre), index.filter(l => new Date(l.date) >= new Date("2026-07-31T22:00Z") && l.date < "2026-08-31T22").length);
    await page.locator(".case").first().tap(); await page.locator(".vue:not([inert]) img:not(.apercu)").waitFor();
    assert.equal(await titre(page), "jeudi 24 décembre 2026"); assert.equal(await page.locator("#legende span").innerText(), "19:42"); await page.waitForTimeout(300); await photo(page, "3-photo");
    await glisser(page, -200, 5); assert.equal(await titre(page), "lundi 21 décembre 2026");
    await glisser(page, 60, 200); await page.locator("#visionneuse").waitFor({ state: "hidden" });
    assert.deepEqual(page.erreurs, []);
  },
  async "vidéo, limites, retour Android, enregistrer et partager"() {
    const { page } = await telephone(); await page.tap("#connexion"); await vignettes(page).nth(5).waitFor();
    await page.evaluate(() => { navigator.canShare = () => true; navigator.share = async o => window.partage = [o.files[0].name, o.files[0].type, o.files[0].size]; });
    await page.locator(".case").nth(3).tap(); const v = page.locator(".vue:not([inert]) video"); await v.waitFor(); await page.waitForTimeout(500);
    assert.ok(await v.evaluate(v => !v.paused && v.currentTime > 0 && !v.muted), "la vidéo se lance avec le son"); await photo(page, "4-video");
    await page.touchscreen.tap(200, 400); await page.waitForTimeout(100); assert.ok(await v.evaluate(v => v.paused), "toucher met en pause");
    await page.tap("#partager"); assert.deepEqual((await page.evaluate(() => window.partage)).slice(0, 2), ["souvenir-2026-12-20-15h03.mp4", "video/mp4"]);
    const [t] = await Promise.all([page.waitForEvent("download"), page.tap("#enregistrer")]); assert.equal(t.suggestedFilename(), "souvenir-2026-12-20-15h03.mp4");
    await glisser(page, 200, 0); await glisser(page, 200, 0); await glisser(page, 200, 0); assert.equal(await titre(page), "jeudi 24 décembre 2026");
    await glisser(page, 200, 0); assert.equal(await titre(page), "jeudi 24 décembre 2026", "rien avant le premier");
    await page.goBack(); await page.locator("#visionneuse").waitFor({ state: "hidden" }); assert.equal(page.url(), URL_); assert.deepEqual(page.erreurs, []);
  },
  async "réouverture sans jeton, puis jeton refusé"() {
    const { page, d } = await telephone(); await page.tap("#connexion"); await vignettes(page).nth(5).waitFor(); await page.waitForFunction(() => localStorage.getItem("bobine-compte"));
    await page.evaluate(() => localStorage.removeItem("bobine-jeton")); d.jetonsValides.clear(); await page.reload();
    await vignettes(page).nth(5).waitFor(); assert.ok(await page.locator("#reconnexion").isVisible(), "la grille s'affiche sans connexion"); await photo(page, "5-reconnexion");
    await page.locator(".case").first().tap(); await page.locator(".vue:not([inert]) img:not(.apercu)").waitFor(); assert.ok(await page.locator("#reconnexion").isHidden());
    assert.deepEqual(await page.evaluate(() => window.demandes[0]), { prompt: "", login_hint: "test@example.com" });
    d.jetonsValides.clear(); await glisser(page, -200, 0); await page.waitForTimeout(200); await page.goBack(); await page.tap("#reconnexion"); await page.waitForTimeout(400);
    await page.locator(".case").nth(2).tap(); await page.locator(".vue:not([inert]) img:not(.apercu)").waitFor(); assert.deepEqual(page.erreurs, []);
  },
  async "dossier remplacé sur Drive"() {
    const { page, d } = await telephone(); d.ancien = true; await page.tap("#connexion"); await vignettes(page).first().or(page.locator(".case").first()).first().waitFor();
    await page.waitForTimeout(300); assert.equal(await page.locator(".case").count(), 1);
    d.ancien = false; await page.reload(); await vignettes(page).nth(5).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem("bobine-racine")), "racine"); assert.deepEqual(page.erreurs, []);
  },
  async "messages : dossier absent, réseau coupé, pas configuré"() {
    let { page, d } = await telephone(); d.absent = true; await page.tap("#connexion"); await page.getByText("Aucun dossier « MesMemories »").waitFor();
    d.absent = false; await page.tap("#menu-bouton"); await page.waitForTimeout(100); await photo(page, "6-menu"); await page.tap("#actualiser"); await vignettes(page).nth(5).waitFor();
    d.coupe = true; await page.locator(".case").first().tap(); await page.locator(".vue:not([inert]) p", { hasText: "Pas de connexion internet" }).waitFor(); d.coupe = false;
    await page.touchscreen.tap(200, 200); await page.locator(".vue:not([inert]) img:not(.apercu)").waitFor(); assert.deepEqual(page.erreurs, []);
    ({ page } = await telephone({ google: false }));
    await page.context().route("**/config.js", r => r.fulfill({ contentType: "text/javascript", body: `export const CONFIG={clientId:"",dossier:"MesMemories",demo:false}` })); await page.reload();
    await page.tap("#connexion"); await page.getByText("pas encore configurée").waitFor();
    await page.tap("#essai"); await vignettes(page).nth(5).waitFor(); assert.deepEqual(page.erreurs, []);
  },
  async "se déconnecter efface tout"() {
    const { page } = await telephone(); await page.tap("#connexion"); await vignettes(page).nth(5).waitFor(); await page.waitForTimeout(500);
    await page.tap("#menu-bouton"); await page.tap("#quitter"); await page.locator("#connexion").waitFor();
    assert.deepEqual(await page.evaluate(async () => [Object.keys(localStorage), await caches.keys()]), [[], []]); assert.deepEqual(page.erreurs, []);
  },
  async "installable et ouverte sans réseau"() {
    const { page, ctx } = await telephone({ google: false, sw: "allow" }); await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForTimeout(400);
    const c = await ctx.newCDPSession(page); assert.deepEqual((await c.send("Page.getInstallabilityErrors")).installabilityErrors.filter(e => e.errorId !== "in-incognito"), []);
    await ctx.setOffline(true); await page.reload(); await page.locator("#accueil h1").waitFor(); assert.equal(await page.title(), "Bobine");
  },
  async "12 000 souvenirs restent fluides"() {
    const { page, ctx } = await telephone({ google: false }); const jours = 86400000, n = 12000;
    await ctx.route("**/demo/index.json", r => r.fulfill({ json: Array.from({ length: n }, (_, i) => ({ ...index[i % index.length], date: new Date(Date.UTC(2026, 11, 28) - i * jours / 4).toISOString() })) }));
    await page.tap("#essai"); await vignettes(page).nth(5).waitFor();
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight / 2)); await page.waitForTimeout(700);
    const [cases, h2, vues] = await page.evaluate(() => [document.querySelectorAll(".case").length, document.documentElement.scrollHeight, [...document.querySelectorAll(".case img.pret")].filter(i => { const r = i.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }).length]);
    assert.ok(cases < 700, `seulement ${cases} cases dans la page`); assert.equal(h2, h, "la hauteur ne bouge pas"); assert.ok(vues >= 12); assert.deepEqual(page.erreurs, []);
  },
  async "gestes rapides : rattraper, enchaîner, refermer aussitôt"() {
    const { page } = await telephone({ google: false }); await page.tap("#essai"); await vignettes(page).nth(5).waitFor();
    const c = await page.context().newCDPSession(page), t = (type, x, y) => c.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    const coup = async dx => { await t("touchStart", 200, 400); for (let k = 1; k <= 4; k++) { await t("touchMove", 200 + dx * k / 4, 400); await page.waitForTimeout(8); } await t("touchEnd"); };
    await page.locator(".case").first().tap(); for (let k = 0; k < 6; k++) await coup(-90); await page.waitForTimeout(800);
    assert.equal(await page.locator("#legende strong").innerText(), await page.evaluate(() => new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date("2026-11-02T11:11:12Z"))), "six coups = six souvenirs");
    const pose = () => page.evaluate(() => { const p = document.querySelector(".piste"); return [getComputedStyle(p).transform, p.getAnimations().length, document.querySelector("#visionneuse").className]; });
    assert.deepEqual(await pose(), ["none", 0, ""], "tout est au repos");
    // Glisser vers le bas puis changer d'avis : la photo revient et la vignette réapparaît.
    await t("touchStart", 200, 300); for (let k = 1; k <= 6; k++) { await t("touchMove", 200, 300 + k * 30); await page.waitForTimeout(10); }
    assert.equal(await page.locator(".envolee").count(), 1); for (let k = 5; k >= 0; k--) { await t("touchMove", 200, 300 + k * 30); await page.waitForTimeout(10); } await t("touchEnd"); await page.waitForTimeout(600);
    assert.deepEqual(await pose(), ["none", 0, ""]); assert.equal(await page.locator(".envolee").count(), 0);
    // Fermer, rouvrir une autre pendant la fermeture, et fermer pendant l'ouverture.
    // Clic direct : après un glissement simulé, Chromium perd des touchers simulés (même sur une page vide).
    const ouvrir = i => page.evaluate(i => document.querySelector(`.case[data-i="${i}"]`).click(), i);
    await page.goBack(); await ouvrir(5); assert.equal(await titre(page), "dimanche 15 novembre 2026"); await page.goBack(); await page.waitForTimeout(80); await ouvrir(5); await page.locator("#legende strong", { hasText: "dimanche 15 novembre 2026" }).waitFor(); await page.locator(".vue:not([inert]) img:not(.apercu)").waitFor();
    await page.goBack(); await page.locator("#visionneuse").waitFor({ state: "hidden" }); await ouvrir(5); await page.goBack(); await page.locator("#visionneuse").waitFor({ state: "hidden" }); await page.waitForTimeout(500);
    assert.ok(await page.locator("#visionneuse").isHidden()); assert.equal(await page.locator(".envolee").count(), 0); assert.equal(await page.locator(".vue").count(), 0); assert.deepEqual(page.erreurs, []);
  },
  async "la photo part bien de sa vignette"() {
    const { page } = await telephone({ google: false }); await page.tap("#essai"); await vignettes(page).nth(5).waitFor(); await page.waitForTimeout(400);
    const ecart = await page.evaluate(async () => { const c = document.querySelectorAll(".case")[1], r = c.getBoundingClientRect(); c.click(); const p = document.querySelector(".piste");
      while (!p.getAnimations().length) await new Promise(requestAnimationFrame); const a = p.getAnimations()[0]; a.pause(); a.currentTime = 0; const i = p.querySelector(".courante img").getBoundingClientRect(); a.play(); return [i.left - r.left, i.width - r.width, i.top + i.height / 2 - r.top - r.height / 2].map(Math.abs); });
    assert.ok(Math.max(...ecart) < 1, "écart en px : " + ecart); await page.waitForTimeout(120); await photo(page, "9-envol"); assert.deepEqual(page.erreurs, []);
  },
  async "la photo se referme exactement sur sa vignette, même à moitié cachée"() {
    for (const retour of ["bouton", "geste"]) for (const decalage of [0, 250, 640]) {
      const { page, ctx } = await telephone(); await page.tap("#connexion"); await vignettes(page).nth(5).waitFor(); await page.evaluate(y => scrollTo(0, y), decalage); await page.waitForTimeout(400);
      // La dernière vignette dont on voit au moins un bout, en bas de l'écran.
      const i = await page.evaluate(() => { const c = [...document.querySelectorAll(".case")].filter(c => { const r = c.getBoundingClientRect(); return r.top < innerHeight - 20 && r.bottom > 120; }).at(-1); c.click(); return +c.dataset.i; });
      await page.locator(".vue.courante img:not(.apercu), .vue.courante video").waitFor(); await page.waitForTimeout(500);
      await page.evaluate(i => { window.trace = []; const p = document.querySelector(".piste"), v = document.querySelector("#visionneuse"); (function voir() { if (v.hidden) return; const m = p.querySelector(".courante .cadre > *"), c = document.querySelector(`.case[data-i="${i}"]`);
        if (m && c) { const a = m.getBoundingClientRect(), b = c.getBoundingClientRect(); trace.push([a.left + a.width / 2 - b.left - b.width / 2, a.top + a.height / 2 - b.top - b.height / 2, scrollY]); } requestAnimationFrame(voir); })(); }, i);
      if (retour === "bouton") await page.tap("#fermer"); else await glisser(page, 20, 260);
      await page.locator("#visionneuse").waitFor({ state: "hidden" }); await page.waitForTimeout(150);
      const { dernier, y, visible } = await page.evaluate(i => { const r = document.querySelector(`.case[data-i="${i}"]`).getBoundingClientRect(); return { dernier: trace.at(-1), y: scrollY, visible: r.top > 60 && r.bottom < innerHeight }; }, i);
      assert.ok(Math.hypot(dernier[0], dernier[1]) < 6, `${retour}, ${decalage} : la photo s'arrête à ${dernier} de sa vignette`); assert.equal(dernier[2], y, "la grille ne bouge plus après"); assert.ok(visible, "la vignette est entière"); assert.deepEqual(page.erreurs, []); await ctx.close();
    }
  },
  async "les deux titres ne se superposent jamais, les boutons ne touchent pas la photo"() {
    const { page } = await telephone({ google: false, options: { viewport: { width: 393, height: 830 } } }); await page.tap("#essai"); await vignettes(page).nth(5).waitFor(); await page.waitForTimeout(400);
    await page.evaluate(() => { window.pire = 0; const o = s => +getComputedStyle(document.querySelector(s)).opacity; (function voir() { if (!document.querySelector("#visionneuse").hidden) pire = Math.max(pire, Math.min(o("header h1"), o(".haut"))); requestAnimationFrame(voir); })(); });
    await page.locator(".case").first().tap(); await page.locator(".vue.courante img:not(.apercu)").waitFor(); await page.waitForTimeout(400);
    const [bas, haut] = await page.evaluate(() => [document.querySelector(".piste").getBoundingClientRect().bottom, document.querySelector("#partager").getBoundingClientRect().top]); assert.ok(haut >= bas, "boutons sous la photo");
    await page.tap("#fermer"); await page.locator("#visionneuse").waitFor({ state: "hidden" }); assert.ok(await page.evaluate(() => pire) < .15, "superposition : " + await page.evaluate(() => pire));
  },
  async "quatre par ligne et barre de dates"() {
    const { page } = await telephone({ google: false }); await page.tap("#essai"); await vignettes(page).nth(5).waitFor(); await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => { const h = document.querySelector(".case").getBoundingClientRect().top, c = document.querySelector(".cases"); return [...c.children].filter(e => e.getBoundingClientRect().top === h).length; }), 4);
    // À chaque endroit, la bulle annonce un mois visible à l'écran.
    for (const part of [0, .1, .25, .5, .8, 1]) { await page.evaluate(p => scrollTo(0, p * (document.documentElement.scrollHeight - innerHeight)), part); await page.waitForTimeout(120);
      const [bulle, vus] = await page.evaluate(() => [document.querySelector(".bulle").textContent, [...document.querySelectorAll(".mois")].filter(m => { const r = m.getBoundingClientRect(); return r.bottom > 60 && r.top < innerHeight; }).map(m => m.firstElementChild.textContent)]); assert.ok(vus.includes(bulle), `${part} : ${bulle} pas dans ${vus}`); }
    await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(100); const b = await page.locator(".poignee").boundingBox(), c = await page.context().newCDPSession(page), t = (type, y) => c.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: b.x + 40, y }] });
    await t("touchStart", b.y + 28); for (let k = 1; k <= 20; k++) { await t("touchMove", b.y + 28 + k * 45); await page.waitForTimeout(12); } assert.equal(await page.locator(".bulle").innerText(), "Février 2024"); assert.ok(await page.evaluate(() => scrollY + innerHeight > document.documentElement.scrollHeight - 3)); await t("touchEnd");
    await page.locator(".poignee").focus(); await page.keyboard.press("Home"); await page.waitForTimeout(100); await page.keyboard.press("ArrowDown"); await page.waitForTimeout(100); assert.equal(await page.locator(".bulle").innerText(), "Novembre 2026"); assert.deepEqual(page.erreurs, []);
  },
  async "récaps : onglet, lecture, pause, retour Android"() {
    const { page } = await telephone(); await page.tap("#connexion"); await vignettes(page).nth(5).waitFor(); await page.evaluate(() => scrollTo(0, 500)); await page.waitForTimeout(200);
    await page.locator("#onglet-recaps").click(); await page.locator(".une img").first().waitFor(); assert.deepEqual(await page.locator("#recaps h2").allInnerTexts(), ["Moments forts", "Saisons", "Années"]);
    const debut = await page.evaluate(() => scrollY); await page.locator(".moments .recap", { hasText: "14 juillet" }).click(); await page.locator(".barres i").first().waitFor(); const n = await page.locator(".barres i").count(); assert.ok(n >= 4);
    const faites = () => page.locator(".barres .faite").count(); assert.equal(await page.locator("#recit-titre").innerText(), "Soirée du 14 juillet");
    await page.waitForFunction(() => document.querySelectorAll(".barres .faite").length === 1); await page.locator("#recit-pause").click(); const la = await faites(); await page.waitForTimeout(4200); assert.equal(await faites(), la, "la pause tient");
    await page.touchscreen.tap(330, 400); await page.waitForTimeout(150); assert.equal(await faites(), la + 1, "toucher à droite avance"); await page.touchscreen.tap(40, 400); await page.waitForTimeout(150); assert.equal(await faites(), la, "à gauche recule");
    await page.goBack(); await page.locator("#recit").waitFor({ state: "hidden" }); assert.ok(await page.locator("#recaps.ouverte").count(), "on revient aux récaps"); await page.locator(".une").click(); await page.waitForTimeout(500); await glisser(page, 5, 280); await page.locator("#recit").waitFor({ state: "hidden" });
    // Jusqu'au bout : le récap se referme tout seul.
    await page.locator(".une").click(); await page.waitForTimeout(400); for (let k = await page.locator(".barres i").count(); k > 0; k--) { await page.touchscreen.tap(330, 400); await page.waitForTimeout(60); } await page.locator("#recit").waitFor({ state: "hidden" }); assert.equal(await page.locator(".plan").count(), 0);
    await page.goBack(); await page.waitForTimeout(400); assert.equal(await page.locator("#recaps.ouverte").count(), 0); assert.equal(await page.evaluate(() => scrollY), debut, "la grille n'a pas bougé"); assert.equal(page.url(), URL_); await page.locator(".case").nth(4).click(); await page.locator("#visionneuse").waitFor(); assert.deepEqual(page.erreurs, []);
  },
  async "grand écran, clavier et mode sombre"() {
    const { page } = await telephone({ google: false, options: { ...devices["Desktop Chrome"], viewport: { width: 1000, height: 760 }, colorScheme: "dark" } });
    await page.waitForTimeout(500); await photo(page, "7-accueil-large"); await page.click("#essai"); await vignettes(page).nth(5).waitFor(); await page.waitForTimeout(400); await photo(page, "8-sombre");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.locator(".case").first().click(); await page.keyboard.press("ArrowRight"); await page.waitForTimeout(400); assert.equal(await titre(page), "lundi 21 décembre 2026");
    await page.keyboard.press("Tab"); assert.ok(await page.evaluate(() => document.activeElement.closest("#visionneuse") !== null)); await page.keyboard.press("Escape"); await page.locator("#visionneuse").waitFor({ state: "hidden" }); assert.deepEqual(page.erreurs, []);
  },
};
const choix = process.argv[2]; let rates = 0;
const lancer = async ([nom, f]) => {
  try { await f(); console.log("ok     " + nom); } catch (e) { rates++; console.log("RATÉ   " + nom + "\n       " + (e.stack ?? e).split("\n").slice(0, 14).join("\n       ")); } };
const choisis = Object.entries(TESTS).filter(([n]) => !choix || n.includes(choix)), rapide = ([n]) => n.startsWith("gestes rapides");
await Promise.all(choisis.filter(t => !rapide(t)).map(lancer));
for (const t of choisis.filter(rapide)) await lancer(t); // seul : il dépend de la vitesse réelle des gestes
await nav.close(); serveur.close(); process.exit(rates ? 1 : 0);
