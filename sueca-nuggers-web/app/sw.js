/* Sueca Nuggers — Service Worker (PWA + Modo Treino Offline)
 * Estratégia Network-First com fallback para cache:
 * - Online: vai sempre buscar a versão mais recente (atualizações instantâneas da Vercel).
 * - Offline: serve o jogo completo a partir da cache para o Modo Treino funcionar sem internet.
 */
const CACHE_NAME = "sueca-nuggers-v44";
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest?v=38",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon.svg",
  "./css/styles.css?v=44",
  "./css/pixel.css?v=44",
  "./js/models-data.js?v=38",
  "./js/i18n.js?v=44",
  "./js/engine.js?v=44",
  "./js/bots.js?v=44",
  "./js/review.js?v=44",
  "./js/net.js?v=44",
  "./js/brawl-art.js?v=44",
  "./js/look.js?v=44",
  "./js/audio.js?v=44",
  "./js/ui.js?v=44",
  "./js/puzzles.js?v=44",
  "./js/chat.js?v=44",
  "./js/customize.js?v=44",
  "./js/falas.js?v=44",
  "./js/conquistas.js?v=44",
  "./js/amigos.js?v=44",
  "./js/cloud.js?v=44",
  "./js/conta.js?v=44",
  "./js/passe.js?v=44",
  "./js/torre.js?v=44",
  "./js/ranking.js?v=44",
  "./js/perfil.js?v=44"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match("./index.html")))
  );
});
