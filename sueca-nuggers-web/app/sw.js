/* Sueca Nuggers — Service Worker (PWA + Modo Treino Offline)
 * Estratégia Network-First com fallback para cache:
 * - Online: vai sempre buscar a versão mais recente (atualizações instantâneas da Vercel).
 * - Offline: serve o jogo completo a partir da cache para o Modo Treino funcionar sem internet.
 */
const CACHE_NAME = "sueca-nuggers-v25";
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest?v=25",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon.svg",
  "./css/styles.css?v=25",
  "./css/pixel.css?v=25",
  "./js/models-data.js?v=25",
  "./js/i18n.js?v=25",
  "./js/engine.js?v=25",
  "./js/bots.js?v=25",
  "./js/review.js?v=25",
  "./js/net.js?v=25",
  "./js/brawl-art.js?v=25",
  "./js/look.js?v=25",
  "./js/audio.js?v=25",
  "./js/ui.js?v=25",
  "./js/puzzles.js?v=25",
  "./js/chat.js?v=25",
  "./js/customize.js?v=25",
  "./js/falas.js?v=25",
  "./js/conquistas.js?v=25",
  "./js/amigos.js?v=25",
  "./js/cloud.js?v=25",
  "./js/conta.js?v=25",
  "./js/perfil.js?v=25"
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
