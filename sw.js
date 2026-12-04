const CACHE = "media-facens-v1";
const FONTES = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const nome of await caches.keys()) {
      if (nome !== CACHE) await caches.delete(nome);
    }
    await self.clients.claim();
  })());
});

const permitido = (url) => url.startsWith(self.location.origin) || FONTES.test(url);

self.addEventListener("message", (e) => {
  if (e.data?.tipo !== "guardar" || !Array.isArray(e.data.urls)) return;
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const urls = e.data.urls
      .filter((u) => typeof u === "string")
      .map((u) => new URL(u, self.location.origin).href)
      .filter(permitido);

    const atuais = new Map(urls.map((u) => [new URL(u).pathname, new URL(u).search]));
    for (const req of await cache.keys()) {
      const url = new URL(req.url);
      if (url.origin === self.location.origin && atuais.has(url.pathname) && atuais.get(url.pathname) !== url.search) {
        await cache.delete(req);
      }
    }

    await Promise.all(urls.map(async (u) => {
      if (await cache.match(u)) return;
      try {
        const r = await fetch(u);
        if (r.ok) await cache.put(u, r);
      } catch {
      }
    }));
  })());
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (req.mode === "navigate" && url.origin === self.location.origin) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const r = await fetch(req);
        if (r.ok) await cache.put(new URL(url.pathname, url.origin).href, r.clone());
        return r;
      } catch {
        return (await cache.match(new URL(url.pathname, url.origin).href))
          || (await cache.match(new URL("/", url.origin).href))
          || Response.error();
      }
    })());
    return;
  }

  if (!permitido(req.url) || url.pathname.endsWith("/sw.js")) return;

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const salvo = await cache.match(req);
    if (salvo) return salvo;
    const r = await fetch(req);
    if (r.ok || r.type === "opaque") cache.put(req, r.clone());
    return r;
  })());
});
