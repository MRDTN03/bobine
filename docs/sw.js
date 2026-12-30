// Permet d'ouvrir l'appli sans réseau. Les souvenirs eux-mêmes sont gardés par drive.js.
const CACHE = "bobine-appli";
const FICHIERS = ["./", "style.css", "manifest.webmanifest", "fonts/figtree.woff2", "icones/logo.svg", "icones/icone.svg", "icones/icone-192.png", "appli.js", "config.js"];

self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS)).then(() => skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(clients.claim()));
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.includes("/demo/")) return;
  // Réseau d'abord : une mise à jour de l'appli est visible dès l'ouverture suivante.
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copie = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copie))); }
    return r;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) ?? Response.error()));
});
