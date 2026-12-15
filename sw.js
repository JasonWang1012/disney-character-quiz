/* Service Worker：圖片快取優先（第二次造訪、離線都能看圖）；網頁／JS／CSS 網路優先（有更新就拿新的）。
 * 版本號來自註冊網址 sw.js?v=N，改版時 N 變動 → 換新快取並刪除舊快取。 */
const VERSION = new URL(self.location.href).searchParams.get("v") || "0";
const CACHE = "disney-quiz-v" + VERSION;
const SCOPE = self.registration.scope;               // 例如 https://xxx.github.io/disney-character-quiz/
const SHELL = ["./", "index.html", "style.css?v=" + VERSION, "questions.js?v=" + VERSION, "app.js?v=" + VERSION];
const NETWORK_TIMEOUT = 4000;                        // 網路太慢時改用快取內容

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.all(SHELL.map((u) => cache.add(new Request(new URL(u, SCOPE), { cache: "reload" })).catch(() => {})))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("disney-quiz-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isImage(url) {
  return url.pathname.startsWith(new URL(SCOPE).pathname + "images/");
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res && res.ok) cache.put(request, res.clone());
  return res;
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  const fromCache = () => cache.match(request, { ignoreSearch: request.mode === "navigate" });
  try {
    const res = await Promise.race([
      fetch(request),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), NETWORK_TIMEOUT))
    ]);
    if (res && res.ok) cache.put(request, res.clone());
    return res;
  } catch (e) {
    const hit = await fromCache();
    if (hit) return hit;
    return fetch(request);
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(SCOPE)) return;
  if (isImage(url)) event.respondWith(cacheFirst(req));
  else event.respondWith(networkFirst(req));
});
