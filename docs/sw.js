// Keeps the whole guide on the iPad so it works with no signal.
// Before publishing, run "python scripts/bump_version.py". It raises VERSION and
// refreshes FILES, which tells every device to fetch the new edition.
const VERSION = 24; // contents f22e3c88a2f6
const FILES = [
  "./",
  "css/phone.css",
  "css/style.css",
  "data/coast.json",
  "data/credits.json",
  "data/destinations.json",
  "data/forecast.json",
  "data/global-datasets.json",
  "data/global.json",
  "data/monthly.json",
  "data/places.json",
  "data/report.json",
  "data/seasons.json",
  "data/sideviews.json",
  "data/sightings.json",
  "data/sources.json",
  "data/week.json",
  "data/whales.json",
  "data/world.json",
  "fonts/atkinson.woff2",
  "fonts/caslon-display.woff2",
  "fonts/caslon-italic.woff2",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "img/beluga-small.jpg",
  "img/beluga.jpg",
  "img/blue-small.jpg",
  "img/blue.jpg",
  "img/bowhead-small.jpg",
  "img/bowhead.jpg",
  "img/brydes-small.jpg",
  "img/brydes.jpg",
  "img/fin-small.jpg",
  "img/fin.jpg",
  "img/gray-small.jpg",
  "img/gray.jpg",
  "img/humpback-small.jpg",
  "img/humpback.jpg",
  "img/minke-small.jpg",
  "img/minke.jpg",
  "img/narwhal-small.jpg",
  "img/narwhal.jpg",
  "img/north-atlantic-right-small.jpg",
  "img/north-atlantic-right.jpg",
  "img/opening-small.jpg",
  "img/opening.jpg",
  "img/orca-small.jpg",
  "img/orca.jpg",
  "img/relief-near.jpg",
  "img/relief.jpg",
  "img/sei-small.jpg",
  "img/sei.jpg",
  "img/side/blue.png",
  "img/side/fin.png",
  "img/side/gray.png",
  "img/side/humpback.png",
  "img/side/minke.png",
  "img/side/orca.png",
  "img/southern-right-small.jpg",
  "img/southern-right.jpg",
  "img/sperm-small.jpg",
  "img/sperm.jpg",
  "img/wave-line.svg",
  "img/wave.svg",
  "img/world/australia-nz.jpg",
  "img/world/north-atlantic.jpg",
  "img/world/north-pacific.jpg",
  "img/world/southern-ocean.jpg",
  "img/world/world.jpg",
  "js/about.js",
  "js/app.js",
  "js/cells.js",
  "js/cityfield.js",
  "js/data.js",
  "js/device.js",
  "js/dots.js",
  "js/filterpanel.js",
  "js/forecast.js",
  "js/global.js",
  "js/launch.js",
  "js/log.js",
  "js/map.js",
  "js/mapart.js",
  "js/more.js",
  "js/phoneweek.js",
  "js/pinmap.js",
  "js/playbar.js",
  "js/projection.js",
  "js/ring.js",
  "js/send.js",
  "js/shapes.js",
  "js/sightings.js",
  "js/sketch.js",
  "js/store.js",
  "js/tracking.js",
  "js/week.js",
  "js/whales.js",
  "js/worldmap.js",
  "manifest.webmanifest"
];

const CACHE = `whale-watcher-${VERSION}`;
const WAIT = 2500;             // give up on a slow network after this long
const REST = 30000;            // then use the saved copy straight away for a while
let slowUntil = 0;

self.addEventListener("install", (event) => {
  // All or nothing, so an edition is never half saved.
  event.waitUntil(caches.open(CACHE)
    .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((n) => n.startsWith("whale-watcher-") && n !== CACHE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

const saved = async (request) => {
  const cache = await caches.open(CACHE);
  const page = request.mode === "navigate" ? "./" : request;
  return cache.match(page, { ignoreSearch: true });
};

/** Photos and lettering: the saved copy first. */
async function cacheFirst(request) {
  const copy = await saved(request);
  if (copy) return copy;
  const reply = await fetch(request);
  if (reply.ok) (await caches.open(CACHE)).put(request, reply.clone());
  return reply;
}

/** Pages, code and data: the network first, the saved copy if it is slow or away. */
async function networkFirst(request) {
  const copy = await saved(request);
  if (copy && Date.now() < slowUntil) return copy;
  const fresh = fetch(request.url, { cache: "no-cache", credentials: "same-origin" });
  if (!copy) return fresh;
  let timer;
  const late = new Promise((_, stop) => { timer = setTimeout(() => stop(new Error("slow network")), WAIT); });
  try {
    const reply = await Promise.race([fresh, late]);
    if (!reply.ok) throw new Error(`status ${reply.status}`);
    slowUntil = 0;
    return reply;
  } catch {
    fresh.catch(() => {});
    slowUntil = Date.now() + REST;
    return copy;
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  const still = ["image", "font"].includes(request.destination) || /\.(jpg|png|svg|woff2)$/.test(url.pathname);
  event.respondWith(still ? cacheFirst(request) : networkFirst(request));
});
