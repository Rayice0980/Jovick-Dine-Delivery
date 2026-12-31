// Cache public page shells only. Orders and account data always come from the network.
const CACHE = "jovick-public-shell-v1";
const PAGES = ["./index.html", "./foods.html", "./dashboard.html", "./checkout.html",
  "./restaurant-dashboard.html", "./login.html", "./signup.html"];
const urls = PAGES.map((p) => new URL(p, self.location.href).href);
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(urls)));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith("jovick-public-shell-") && key !== CACHE).map((key) => caches.delete(key))
  )));
});
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || !urls.includes(event.request.url)) return;
  event.respondWith(fetch(event.request).then((response) => {
    if (response.ok) {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(event.request, copy));
    }
    return response;
  }).catch(() => caches.match(event.request)));
});
