// The whole test run in Safari's engine: npm test   (or: node run.mjs map offline)
import { webkit } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { serve } from "./serve.mjs";

const SHOTS = new URL("./screenshots/", import.meta.url);
mkdirSync(SHOTS, { recursive: true });
const data = (n) => JSON.parse(readFileSync(new URL(`../docs/data/${n}.json`, import.meta.url), "utf8"));
const seasons = data("seasons"), whales = data("whales"), week = data("week"), sky = data("sightings"), coast = data("coast");
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const RANK = { Peak: 3, Good: 2, Possible: 1, Rare: 0 };
const TALL = [820, 1180], WIDE = [1180, 820];

const server = await serve(0);
const HOME = `http://localhost:${server.address().port}/whale-watcher/`;
const browser = await webkit.launch();
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(where = "", { size = TALL, opened = true, home = HOME, sw = "block", motion = "no-preference", allow = [], extra } = {}) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: sw, reducedMotion: motion });
  if (opened) await ctx.addInitScript(() => sessionStorage.setItem("opened", "yes"));
  const page = await ctx.newPage();
  const faults = [];
  const ok = (t) => allow.some((a) => t.includes(a)) || t.includes("Service Worker registration blocked by Playwright");
  page.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !ok(m.text())) faults.push(`console: ${m.text()}`); });
  page.on("pageerror", (e) => faults.push(`page error: ${e.message}`));
  page.on("requestfailed", (r) => { if (!ok(r.url())) faults.push(`failed: ${r.url()} ${r.failure()?.errorText}`); });
  page.on("response", (r) => { if (r.status() >= 400 && !ok(r.url())) faults.push(`${r.status()}: ${r.url()}`); });
  page.on("request", (r) => { if (!/^(data|blob):/.test(r.url()) && new URL(r.url()).host !== new URL(home).host) faults.push(`other domain: ${r.url()}`); });
  await extra?.(ctx, page);
  await page.goto(home + where);
  page.faults = faults;
  page.done = async () => { await ctx.close(); if (faults.length) throw new Error(faults.join("\n    ")); };
  page.shot = (n, opts = {}) => page.screenshot({ path: new URL(`${n}.png`, SHOTS).pathname.replace(/^\/(\w:)/, "$1"), scale: "css", ...opts });
  return page;
}
const is = (a, b, what) => { if (a !== b) throw new Error(`${what}: expected ${b}, got ${a}`); };
const yes = (v, what) => { if (!v) throw new Error(what); };
const h1 = (p) => p.locator("main h1").first().textContent();
const look = (p) => p.evaluate(() => { const i = document.querySelector(".screen-map").inspect();
  return { ...i, dots: i.dots.map((d) => ({ n: d.n, r: d.r, x: (d.at[0] - i.view.x) * i.view.scale, y: (d.at[1] - i.view.y) * i.view.scale, species: d.tally })) }; });
const settle = async (p) => { await p.waitForFunction(() => document.querySelector(".screen-map")?.inspect?.()?.dots && !document.querySelector(".screen-map").inspect().moving); await sleep(850); };

const tests = {
  async "opening shows, then leaves by itself"() {
    const p = await open("", { opened: false });
    yes(await p.locator("#opening").isVisible(), "opening is missing");
    await sleep(900); await p.shot("opening-tall");
    await p.waitForSelector("#opening", { state: "detached", timeout: 4000 });
    await p.reload(); await sleep(300);
    is(await p.locator("#opening").count(), 0, "opening shown twice in one launch");
    await p.done();
  },
  async "opening can be skipped"() {
    const p = await open("", { opened: false, size: WIDE });
    await sleep(500); await p.shot("opening-wide");
    const t = Date.now(); await p.tap("#opening");
    await p.waitForSelector("#opening", { state: "detached" });
    yes(Date.now() - t < 1200, "skip was slow");
    await p.done();
  },
  async "opening never blocks when its photo or script fails"() {
    for (const bad of ["**/img/opening.jpg", "**/js/app.js"]) {
      const p = await open("", { opened: false, allow: ["opening.jpg", "app.js", "preloaded", "Failed to load", "failed"], extra: (c) => c.route(bad, (r) => r.abort()) });
      await sleep(3300);
      yes(!(await p.locator("#opening").count()) || !(await p.locator("#opening").isVisible()), `opening stuck without ${bad}`);
      await p.done();
    }
  },
  async "navigation, back button and refresh on every route"() {
    const p = await open();
    is(await h1(p), "This week", "home");
    await p.tap('[data-tab="map"]'); await p.waitForSelector(".living");
    await p.tap('[data-tab="whales"]'); await p.waitForSelector(".gallery");
    await p.tap('.card[href="#/whales/blue"]'); await p.waitForSelector(".portrait"); is(await h1(p), "Blue whale", "whale page");
    await p.tap(".about-link"); await p.waitForSelector(".about"); is(await h1(p), "About this guide", "about");
    await p.goBack(); await p.waitForSelector(".portrait");
    await p.goBack(); await p.waitForSelector(".gallery");
    await p.goBack(); await p.waitForSelector(".living");
    await p.goBack(); await p.waitForSelector(".feature");
    await p.done();
    const routes = { "#/week": "This week", "#/map": MONTHS[+new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", month: "numeric" }).format() - 1],
      "#/whales": "The whales", "#/about": "About this guide", "#/nonsense": "This week", ...Object.fromEntries(whales.order.map((id) => [`#/whales/${id}`, whales.whales[id].name])) };
    await Promise.all(Object.entries(routes).map(async ([r, title]) => {
      const q = await open(r); await q.waitForSelector("main h1"); await q.reload(); await q.waitForSelector("main h1");
      is(await h1(q), title, `refresh ${r}`); await q.done();
    }));
  },
  async "the home whale is right in all 12 months, early and late"() {
    const p = await open(); await p.waitForSelector(".feature h2");
    for (let m = 0; m < 12; m++) for (const [day, part] of [[10, "early"], [20, "late"]]) {
      await p.goto(`${HOME}?date=2027-${String(m + 1).padStart(2, "0")}-${day}#/week`);
      await p.waitForSelector(".feature h2");
      const lvl = (id) => seasons.species[id].months[m];
      const star = whales.order.reduce((b, id) => (RANK[lvl(id)] > RANK[lvl(b)] ? id : b));
      is(await p.locator(".feature h2").textContent(), whales.whales[star].name, `${MONTHS[m]} whale`);
      is(week.months[m].whale, star, `${MONTHS[m]} words belong to the right whale`);
      const text = await p.locator(".feature-words").textContent();
      week.months[m][part].forEach((s) => yes(text.includes(s), `${MONTHS[m]} ${part} words missing`));
      yes(!/%/.test(text), "percentage shown");
      is(await p.locator(".cards .card").count(), whales.order.filter((id) => id !== star && RANK[lvl(id)] > 0).length, `${MONTHS[m]} cards`);
      yes((await p.locator(".page-title").textContent()).includes(`${MONTHS[m]} ${day}`), "date");
      if (part === "early") { await p.locator(".feature img").evaluate((i) => i.decode()); await sleep(550); await p.shot(`month-${String(m + 1).padStart(2, "0")}`); }
    }
    const maps = await p.locator(".spot a").evaluateAll((a) => a.map((x) => x.href));
    yes(maps.length >= 4 && maps.length <= 6 && maps.every((u) => u.startsWith("https://maps.apple.com/")), "Apple Maps links");
    await p.done();
  },
  async "map: slider, months, all year, play and pause"() {
    const p = await open("?date=2027-08-15#/map"); await settle(p);
    is(await h1(p), "August", "opens on the current month");
    for (let m = 0; m < 12; m++) {
      await p.tap(`[data-month="${m}"]`);
      const want = sky.sightings.filter((s) => +s.date.slice(5, 7) === m + 1).length;
      is(await h1(p), MONTHS[m], "month name");
      is((await look(p)).dots.reduce((t, d) => t + d.n, 0), want, `${MONTHS[m]} dots`);
      is(await p.locator('[data-species=""] b').textContent(), String(want), `${MONTHS[m]} count`);
    }
    await p.locator(".slider input").fill("2"); is(await h1(p), "March", "slider");
    const s = await p.locator(".slider input").boundingBox();
    await p.touchscreen.tap(s.x + s.width - 22, s.y + s.height / 2); is(await h1(p), "December", "tap on the slider track");
    await p.tap(".allyear"); is(await h1(p), "All year", "all year");
    is((await look(p)).dots.reduce((t, d) => t + d.n, 0), sky.sightings.length, "all year dots");
    await p.tap('[data-month="10"]');
    const seen = [], from = Date.now();
    await p.tap(".play");
    while (Date.now() - from < 6300) { const t = await h1(p); if (seen.at(-1)?.[0] !== t) seen.push([t, Date.now() - from]); await sleep(40); }
    is(seen.map((x) => x[0]).slice(0, 4).join(), "November,December,January,February", "playing loops through the year");
    const gap = (seen[3][1] - seen[1][1]) / 2; yes(gap > 1300 && gap < 1750, `month pace ${gap}ms`);
    await p.tap(".play"); const held = await h1(p); await sleep(1900); is(await h1(p), held, "pause");
    await p.done();
  },
  async "map: view buttons, filters and friendly messages"() {
    const p = await open("?date=2027-08-15#/map"); await settle(p);
    const far = (await look(p)).view.scale;
    for (const [id, town] of [["morro", "Morro Bay"], ["avila", "Avila Beach"], ["coast", "Cambria"]]) {
      const before = (await look(p)).view.scale;
      await p.tap(`[data-place="${id}"]`); await sleep(500);
      const mid = (await look(p)).view.scale, end = (await settle(p), await look(p));
      yes(mid !== before && mid !== end.view.scale, `${id} did not zoom smoothly`);
      yes(end.labels.some((l) => l.name === town), `${id} should show ${town}`);
      yes(id === "coast" ? Math.abs(end.view.scale - far) < 0.01 : end.view.scale > far * 2, `${id} zoom ${end.view.scale} from ${far}`);
    }
    for (const id of whales.order) {
      await p.tap(`[data-species="${id}"]`);
      const want = sky.sightings.filter((s) => s.species === id && s.date.slice(5, 7) === "08").length;
      is(await p.locator(`[data-species="${id}"] b`).textContent(), String(want), `${id} count`);
      is(await p.locator(".calm").isVisible(), want === 0, `${id} quiet message`);
      yes((await look(p)).dots.every((d) => Object.keys(d.species).join() === id), "filter shows only one species");
    }
    await sleep(800); await p.shot("map-quiet-tall");
    await p.tap(".calm .button"); is(await h1(p), "All year", "quiet message button");
    is(await p.locator(".calm").isVisible(), false, "message clears");
    await p.tap('[data-place="avila"]'); await p.tap('[data-species="orca"]'); await settle(p);
    let farther = 0;
    for (let m = 0; m < 12; m++) {
      await p.tap(`[data-month="${m}"]`);
      const { dots, size } = await look(p), top = await p.evaluate(() => document.querySelector(".months").offsetTop);
      const seen = dots.some((d) => d.x > 0 && d.x < size[0] && d.y > 0 && d.y < top - 14);
      is(await p.locator(".calm").isVisible(), !seen, `${MONTHS[m]} close-up message`);
      if (dots.length && !seen && !farther++) { await sleep(800); await p.shot("map-look-farther"); }
    }
    yes(farther, "close-up message never appeared");
    await p.done();
  },
  async "map: tapping single and grouped dots"() {
    for (const size of [TALL, WIDE]) {
      const tag = size === TALL ? "tall" : "wide";
      const p = await open("?date=2027-07-15#/map", { size }); await settle(p);
      const box = await p.locator(".living").boundingBox();
      const { dots } = await look(p);
      const free = (d) => d.y > 90 && d.y < box.height - 290 && d.x > 30 && d.x < box.width - 260 && !(d.y < 90 && d.x < 480);
      const alone = (d) => dots.every((o) => o === d || Math.hypot(o.x - d.x, o.y - d.y) > 50);
      const single = dots.find((d) => d.n === 1 && free(d) && alone(d)), many = dots.filter(free).sort((a, b) => b.n - a.n)[0];
      for (const [d, dx, name] of [[single, 0, "single"], [single, 21, "single-edge"], [many, 0, "group"]]) {
        await p.touchscreen.tap(box.x + d.x + dx, box.y + d.y + (dx ? 0 : 0));
        await p.waitForSelector(".sheet.open"); await sleep(450);
        is(await p.locator(".sheet li").count(), d.n, `${name} rows`);
        const row = await p.locator(".sheet li").first().textContent();
        yes(/whale|Orca/.test(row) && /\d{4}/.test(row) && /Shared by \S/.test(row), "row says species, date and source");
        yes((await p.locator(".sheet li a").first().getAttribute("href")).startsWith("https://www.gbif.org/occurrence/"), "record link");
        await p.shot(`panel-${name}-${tag}`);
        if (name === "group") {
          const moved = await p.locator(".sheet ul").evaluate((u) => { u.scrollTop = 400; return u.scrollTop; });
          yes(moved > 200, "long list scrolls");
        }
        await p.tap(".close"); await sleep(400);
        is(await p.locator(".sheet.open").count(), 0, "panel closes");
      }
      await p.tap(".allyear"); await p.tap(".aslist"); await sleep(400);
      is(await p.locator(".sheet li").count(), sky.sightings.length, "full list");
      is(await p.locator(".sheet .approx").count(), sky.sightings.filter((s) => s.approx).length, "approximate notes");
      await p.done();
    }
  },
  async "map: labels are true to the shoreline and never collide"() {
    const COS = Math.cos((35.25 * Math.PI) / 180);
    const check = async (size) => {
      const p = await open("?date=2027-07-15#/map", { size }); await settle(p);
      const total = new Set();
      for (const place of ["coast", "morro", "avila"]) {
        await p.tap(`[data-place="${place}"]`); await settle(p);
        const s = await look(p), v = s.view, tag = `${size.join("x")} ${place}`;
        const XY = (lon, lat) => [((lon + 121.2) * COS - v.x) * v.scale, (35.25 - lat - v.y) * v.scale];
        for (const l of s.labels) {
          total.add(l.name);
          const t = coast.towns.find((x) => x.name === l.name), [x, y] = XY(t.lon, t.lat);
          yes(Math.hypot(l.x - x, l.y - y) < 0.5, `${tag}: ${l.name} is off its true place`);
          let near = Infinity;
          for (const line of coast.shore) for (const q of line) { const [a, b] = XY(...q); near = Math.min(near, Math.hypot(a - x, b - y)); }
          yes((near / v.scale) * 111.2 < 3, `${tag}: ${l.name} is far from the shore`);
          s.labels.forEach((o) => { if (o !== l) yes(l.box[0] > o.box[2] || o.box[0] > l.box[2] || l.box[1] >= o.box[3] || o.box[1] >= l.box[3], `${tag}: ${l.name} touches ${o.name}`); });
          const panels = await p.evaluate(() => { const b = document.querySelector(".living").getBoundingClientRect();
            return [".views", ".filters"].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.left - b.left, r.top - b.top, r.right - b.left, r.bottom - b.top, q]; }); });
          panels.forEach((r) => yes(l.box[0] > r[2] || r[0] > l.box[2] || l.box[1] > r[3] || r[1] > l.box[3], `${tag}: ${l.name} is under ${r[4]}`));
          yes(l.box[2] < size[0], `${tag}: ${l.name} runs off the edge`);
        }
        if (place === "coast") is(s.labels.length, 6, `${tag}: towns`);
      }
      is(total.size, 6, "all towns"); await p.done();
    };
    await Promise.all([TALL, WIDE, [744, 1133]].map(check));
    await Promise.all([[1133, 744], [1024, 1366], [1366, 1024]].map(check));
  },
  async "every sighting is in the water or at its edge"() {
    const KX = 111.2 * Math.cos((35.25 * Math.PI) / 180), KY = 111.2;
    const inside = (x, y) => { let hit = false; for (const r of coast.land) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [a, b] = r[i], [c, d] = r[j]; if ((b > y) !== (d > y) && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit; } return hit; };
    let ashore = 0, worst = 0;
    for (const s of sky.sightings) if (inside(s.lon, s.lat)) {
      ashore++; let near = Infinity;
      for (const l of coast.shore) for (let i = 1; i < l.length; i++) {
        const [ax, ay, bx, by] = [(l[i - 1][0] - s.lon) * KX, (l[i - 1][1] - s.lat) * KY, (l[i][0] - s.lon) * KX, (l[i][1] - s.lat) * KY];
        const t = Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)));
        near = Math.min(near, Math.hypot(ax + t * (bx - ax), ay + t * (by - ay)));
      }
      worst = Math.max(worst, near); yes(near <= 1, `${s.id} is ${near.toFixed(1)} km inland`);
    }
    return `${ashore} of ${sky.sightings.length} touch the drawn edge, at most ${worst.toFixed(2)} km`;
  },
  async "every whale page"() {
    await Promise.all(whales.order.map(async (id) => {
      const p = await open(`?date=2027-03-05#/whales/${id}`); const w = whales.whales[id];
      await p.waitForSelector(".minimap-words .button");
      const text = await p.locator("main").textContent();
      for (const k of ["name", "latin", "tagline", "size", "blow", "back", "tail", "coast", "delight"]) yes(text.includes(w[k]), `${id} ${k}`);
      yes((await p.locator(".ring").getAttribute("aria-label")).includes(`March: ${seasons.species[id].months[2]}`), `${id} ring`);
      if (w.few) yes(text.includes(w.few.split("{n}")[1]), `${id} says records are few`);
      yes(/Photo: /.test(text), "credit");
      await p.tap(".minimap-words .button"); await settle(p);
      is((await look(p)).dots.reduce((t, d) => t + d.n, 0), sky.sightings.filter((s) => s.species === id).length, `${id} big map link`);
      await p.done();
    }));
  },
  async "works offline after the first visit"() {
    const own = await serve(0); const home = `http://localhost:${own.address().port}/whale-watcher/`;
    const p = await open("?date=2027-08-15", { home, sw: "allow" });
    await p.evaluate(() => navigator.serviceWorker.ready);
    await p.waitForFunction(async () => { const k = await caches.keys(); return k.length && (await (await caches.open(k[0])).keys()).length > 40 && navigator.serviceWorker.controller; });
    own.closeAllConnections(); await new Promise((r) => own.close(r));
    p.removeAllListeners("requestfailed"); p.removeAllListeners("console");
    for (const [r, q] of [["#/week", ".feature h2"], ["#/map", ".living .dots"], ["#/whales", ".gallery"], ["#/whales/orca", ".minimap-words .button"], ["#/about", ".about"]]) {
      await p.goto(`${home}?date=2027-08-15${r}`); await p.reload(); await p.waitForSelector(q);
      await sleep(900);
      const broken = await p.locator("main img").evaluateAll((l) => l.filter((i) => i.complete && !i.naturalWidth).length);
      is(broken + await p.locator(".photo-missing, .sorry").count(), 0, `${r} pictures offline`);
      if (r === "#/map") { await settle(p); yes((await look(p)).dots.length > 5, "offline dots"); await p.shot("offline-map"); }
    }
    await p.done();
  },
  async "updates arrive, old copies go, and a slow network falls back"() {
    let slow = false, bumped = false;
    const own = await serve(0, (rel, body) => {
      if (rel === "sw.js" && bumped) return String(body).replace(/const VERSION = \d+/, "const VERSION = 9999");
      if (rel === "data/week.json" && bumped) return String(body).replace("Cavalier Boardwalk", "Updated Boardwalk");
      return body;
    }, () => (slow ? sleep(9000) : null));
    const home = `http://localhost:${own.address().port}/whale-watcher/`;
    const p = await open("", { home, sw: "allow" });
    await p.waitForFunction(() => navigator.serviceWorker.controller);
    bumped = true; await p.goto(home); await p.waitForSelector(".spot h3");
    is(await p.locator(".spot h3").first().textContent(), "Updated Boardwalk", "update shows on the next online visit");
    await p.waitForFunction(async () => (await caches.keys()).join() === "whale-watcher-9999", null, { timeout: 15000 });
    slow = true; const t = Date.now(); await p.goto(`${home}#/week`); await p.reload(); await p.waitForSelector(".feature h2");
    const took = Date.now() - t; yes(took < 8000, `slow network took ${took}ms`);
    p.faults.length = 0; await p.done(); own.closeAllConnections(); own.close();
    return `slow network: ready in ${(took / 1000).toFixed(1)}s`;
  },
  async "reduced motion"() {
    const p = await open("?date=2027-08-15#/map", { motion: "reduce" }); await sleep(900);
    is(await p.locator(".glint").isVisible(), false, "water stays still");
    const a = await p.locator(".dots").evaluate((c) => c.toDataURL()); await sleep(600);
    is(await p.locator(".dots").evaluate((c) => c.toDataURL()) === a, true, "dots stay still");
    await p.tap('[data-place="morro"]'); await sleep(80); yes((await look(p)).view.scale > 800, "zoom is instant");
    await p.tap(".play"); await sleep(1700); yes(await h1(p) !== "August", "play still works"); await p.tap(".play");
    await p.goto(`${HOME}#/week`); await p.waitForSelector(".feature");
    await sleep(500);
    const moving = await p.evaluate(() => document.getAnimations().filter((x) => x.playState === "running").map((x) => `${x.animationName || x.transitionProperty} on ${x.effect.target.className}`).join());
    is(moving, "", "running animations"); await p.done();
    const q = await open("", { motion: "reduce", opened: false }); await q.waitForSelector("#opening", { state: "detached", timeout: 4000 }); await q.done();
  },
  async "animations pause while hidden"() {
    const p = await open("#/week"); await p.waitForSelector(".feature"); await sleep(600);
    await p.evaluate(() => { Object.defineProperty(document, "hidden", { get: () => true }); document.dispatchEvent(new Event("visibilitychange")); });
    is(await p.evaluate(() => document.getAnimations().filter((x) => x.playState === "running").length), 0, "running while hidden");
    await p.done();
  },
  async "failed data and photos get a friendly message"() {
    let down = true;
    const p = await open("#/week", { allow: ["week.json", "gray", "Failed to load", "could not load", "due to"], extra: async (c) => {
      await c.route("**/data/week.json", (r) => (down ? r.fulfill({ status: 500, body: "" }) : r.continue()));
      await c.route("**/img/*gray*", (r) => r.abort()); } });
    await p.waitForSelector(".sorry"); await sleep(550); await p.shot("sorry");
    down = false; await p.tap("#again"); await p.waitForSelector(".feature");
    await p.goto(`${HOME}#/whales/gray`); await p.waitForSelector(".photo-missing"); await sleep(600); await p.shot("photo-missing");
    await p.done();
  },
  async "sizes: taps at least 48px, words at least 18px, nothing cut off"() {
    for (const size of [TALL, WIDE]) await Promise.all(["#/week", "#/map", "#/whales", "#/whales/minke", "#/about"].map(async (r) => {
      const p = await open(`?date=2027-08-15${r}`, { size }); await p.waitForSelector("main h1"); await sleep(1200);
      const bad = await p.evaluate(() => {
        const out = [];
        document.querySelectorAll("a, button, summary, input").forEach((e) => { const b = e.getBoundingClientRect(); if (b.width && getComputedStyle(e).visibility !== "hidden" && (b.height < 47.5 || b.width < 44)) out.push(`small tap ${e.textContent.trim().slice(0, 30)} ${b.width | 0}x${b.height | 0}`); });
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) { const e = walk.currentNode.parentElement; if (!walk.currentNode.data.trim() || e.closest("svg, script, noscript, .hidden-words")) continue; const f = parseFloat(getComputedStyle(e).fontSize); if (f < 18) out.push(`small words ${f}px ${walk.currentNode.data.trim().slice(0, 30)}`); }
        if (document.documentElement.scrollHeight > Math.max(innerHeight, document.body.offsetHeight) + 1) out.push("empty strip below the page");
        if (document.documentElement.scrollWidth > innerWidth) out.push(`page is ${document.documentElement.scrollWidth}px wide`);
        return [...new Set(out)];
      });
      await p.done(); yes(!bad.length, `${r} ${size}: ${bad.slice(0, 6).join("; ")}`);
    }));
  },
  async "words stand out from what is behind them (WCAG AA)"() {
    const notes = [];
    for (const size of [TALL, WIDE]) await Promise.all(["#/week", "#/map", "#/whales", "#/whales/gray", "#/whales/orca", "#/about"].map(async (r) => {
      const p = await open(`?date=2027-08-15${r}`, { size }); await p.waitForSelector("main h1"); await sleep(1400);
      await p.addStyleTag({ content: "#bubbles,.photo-missing{display:none} .tabs{position:absolute!important;top:0;bottom:auto!important;transform:translateY(-300px)}" });
      const full = r !== "#/map";
      const words = await p.evaluate(() => {
        const out = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) {
          const n = walk.currentNode, e = n.parentElement;
          if (!n.data.trim() || e.closest("svg, script, noscript, .tabs, .sheet, .calm[hidden]")) continue;
          const s = getComputedStyle(e), px = parseFloat(s.fontSize), range = document.createRange(); range.selectNodeContents(n);
          for (const b of range.getClientRects()) if (b.width > 3) out.push({ t: n.data.trim().slice(0, 28), c: s.color.match(/[\d.]+/g).map(Number), big: px >= 24 || (px >= 18.66 && +s.fontWeight >= 700), x: b.x, y: b.y + scrollY, w: b.width, h: b.height });
        }
        return out;
      });
      await p.addStyleTag({ content: "*{color:transparent!important;text-decoration-color:transparent!important}" });
      const png = (await p.screenshot({ fullPage: full, scale: "css" })).toString("base64");
      const low = await p.evaluate(async ({ png, words }) => {
        const img = new Image(); img.src = `data:image/png;base64,${png}`; await img.decode();
        const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, 0, 0);
        const lum = (a) => { const [r, g, b] = [0, 1, 2].map((i) => { const v = a[i] / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
        const bad = [];
        for (const w of words) {
          if (w.y < 0 || w.y + w.h > img.height) continue;
          const d = x.getImageData(w.x, w.y, Math.max(1, w.w), Math.max(1, w.h)).data, f = lum(w.c), all = [];
          for (let i = 0; i < d.length; i += 28) { const b = lum(d.subarray(i, i + 3)); all.push((Math.max(f, b) + 0.05) / (Math.min(f, b) + 0.05)); }
          all.sort((a, b) => a - b); const worst = all[Math.floor(all.length * 0.05)];
          if (worst < (w.big ? 3 : 4.5)) bad.push(`"${w.t}" ${worst.toFixed(1)}`);
        }
        return bad;
      }, { png, words });
      await p.done(); if (low.length) notes.push(`${r} ${size[0]}: ${[...new Set(low)].slice(0, 6).join(", ")}`);
    }));
    yes(!notes.length, notes.join("\n"));
  },
  async "pictures of every screen"() {
    for (const [size, tag] of [[TALL, "tall"], [WIDE, "wide"]]) await Promise.all([["week", "#/week"], ["map", "#/map"], ["whales", "#/whales"], ["about", "#/about"], ...whales.order.map((id) => [id, `#/whales/${id}`])].map(async ([name, r]) => {
      const p = await open(`?date=2027-08-15${r}`, { size }); await p.waitForSelector("main h1"); await sleep(1500);
      await p.shot(`${name}-${tag}`);
      if (name !== "map") { await p.addStyleTag({ content: ".tabs{display:none!important}#bubbles{display:none}" }); await p.evaluate(() => document.querySelectorAll("img").forEach((i) => { i.loading = "eager"; })); await sleep(700); await p.shot(`${name}-${tag}-full`, { fullPage: true }); }
      await p.done();
    }));
  },
};

const wanted = process.argv.slice(2);
const queue = Object.entries(tests).filter(([n]) => !wanted.length || wanted.some((w) => n.includes(w)));
const started = Date.now();
await Promise.all(Array.from({ length: 4 }, async () => {
  while (queue.length) {
    const [name, run] = queue.shift();
    try { const note = await run(); results.push(true); console.log(`ok    ${name}${note ? ` (${note})` : ""}`); }
    catch (e) { results.push(false); console.log(`FAIL  ${name}\n    ${e.message.split("\n").slice(0, 8).join("\n    ")}`); }
  }
}));
await browser.close(); server.closeAllConnections(); server.close();
const failed = results.filter((r) => !r).length;
console.log(`${results.length - failed} passed, ${failed} failed, ${((Date.now() - started) / 1000).toFixed(0)}s`);
process.exit(failed ? 1 : 0);
