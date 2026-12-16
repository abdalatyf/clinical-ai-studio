/* Clinical AI Studio PWA v2.1 Service Worker — 100% Self-Hosted Offline Cache */
const CACHE_VERSION = "clinical-ai-studio-v2.1.0";

const APP_SHELL_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./styles.css",
  "./engine.js",
  "./spen-canvas.js",
  "./canvas-widgets.js",
  "./pyodide-worker.js",
  "./chapters/index.json",
  "./chapters/3_0_1.json",
  "./chapters/3_0_2.json",
  "./chapters/3_0_3.json",
  "./chapters/3_1_1.json",
  "./chapters/module_3_0_1.html",
  "./chapters/module_3_0_2.html",
  "./chapters/module_3_0_3.html",
  "./chapters/module_3_1_1.html",
  "./assets/icons/icon-192.svg",
  "./assets/icons/icon-512.svg",
  "./assets/vendor/katex/katex.min.css",
  "./assets/vendor/katex/katex.min.js",
  "./assets/vendor/katex/contrib/auto-render.min.js",
  "./assets/vendor/katex/fonts/KaTeX_AMS-Regular.woff2",
  "./assets/vendor/katex/fonts/KaTeX_Caligraphic-Bold.woff2",
  "./assets/vendor/katex/fonts/KaTeX_Caligraphic-Regular.woff2",
  "./assets/vendor/katex/fonts/KaTeX_Fraktur-Bold.woff2",
  "./assets/vendor/katex/fonts/KaTeX_Fraktur-Regular.woff2",
  "./assets/vendor/katex/fonts/KaTeX_Main-Bold.woff2",
  "./assets/vendor/katex/fonts/KaTeX_Main-BoldItalic.woff2",
  "./assets/vendor/katex/fonts/KaTeX_Main-Italic.woff2",
  "./assets/vendor/katex/fonts/KaTeX_Main-Regular.woff2",
  "./assets/vendor/katex/fonts/KaTeX_Math-BoldItalic.woff2",
  "./assets/vendor/katex/fonts/KaTeX_Math-Italic.woff2",
  "./assets/vendor/katex/fonts/KaTeX_SansSerif-Bold.woff2",
  "./assets/vendor/katex/fonts/KaTeX_SansSerif-Italic.woff2",
  "./assets/vendor/katex/fonts/KaTeX_SansSerif-Regular.woff2",
  "./assets/vendor/katex/fonts/KaTeX_Script-Regular.woff2",
  "./assets/vendor/katex/fonts/KaTeX_Size1-Regular.woff2",
  "./assets/vendor/katex/fonts/KaTeX_Size2-Regular.woff2",
  "./assets/vendor/katex/fonts/KaTeX_Size3-Regular.woff2",
  "./assets/vendor/katex/fonts/KaTeX_Size4-Regular.woff2",
  "./assets/vendor/katex/fonts/KaTeX_Typewriter-Regular.woff2"
];

const PYODIDE_OFFLINE_ASSETS = [
  "./assets/vendor/pyodide/pyodide.js",
  "./assets/vendor/pyodide/pyodide.mjs",
  "./assets/vendor/pyodide/pyodide.asm.js",
  "./assets/vendor/pyodide/pyodide.asm.wasm",
  "./assets/vendor/pyodide/python_stdlib.zip",
  "./assets/vendor/pyodide/pyodide-lock.json",
  "./assets/vendor/pyodide/numpy-2.0.2-cp312-cp312-pyodide_2024_0_wasm32.whl"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(async (cache) => {
      await cache.addAll(APP_SHELL_ASSETS);
      Promise.allSettled(PYODIDE_OFFLINE_ASSETS.map((url) => cache.add(url))).catch(() => {});
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "CACHE_PYODIDE") {
    event.waitUntil(
      caches.open(CACHE_VERSION).then(async (cache) => {
        await cache.addAll(PYODIDE_OFFLINE_ASSETS);
        const clients = await self.clients.matchAll();
        clients.forEach((c) => c.postMessage({ type: "PYODIDE_CACHED", ok: true }));
      }).catch(async () => {
        const clients = await self.clients.matchAll();
        clients.forEach((c) => c.postMessage({ type: "PYODIDE_CACHED", ok: false }));
      })
    );
  }
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const reqUrl = new URL(event.request.url);
  if (reqUrl.origin !== self.location.origin) return;

  if (reqUrl.pathname.includes("/assets/")) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((resp) => {
          if (resp && resp.status === 200) {
            const copy = resp.clone();
            caches.open(CACHE_VERSION).then((c) => c.put(event.request, copy));
          }
          return resp;
        });
      })
    );
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((resp) => {
        if (resp && resp.status === 200) {
          const copy = resp.clone();
          caches.open(CACHE_VERSION).then((c) => c.put(event.request, copy));
        }
        return resp;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || caches.match("./index.html")))
  );
});
