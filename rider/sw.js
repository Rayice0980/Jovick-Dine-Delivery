const CACHE = "jovick-rider-shell-v4";
const ASSETS = [
  "./index.html", "./manifest.webmanifest", "./icon.svg", "./icon-192.png", "./icon-512.png",
  "../styles/fleet.css", "../scripts/rider-live.mjs", "../scripts/rider-api.mjs",
  "../scripts/supabase-client.js", "../scripts/supabase-config.js"
].map((path) => new URL(path, self.location.href).href);
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => (key.startsWith("jovick-rider-demo-") || key.startsWith("jovick-rider-shell-")) && key !== CACHE).map((key) => caches.delete(key))
  )));
});
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || !ASSETS.includes(event.request.url)) return;
  event.respondWith(fetch(event.request).then((response) => {
    if (response.ok) {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(event.request, copy));
    }
    return response;
  }).catch(() => caches.match(event.request)));
});
