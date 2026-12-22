// The whole test run in Safari's engine: npm test   (or: node run.mjs map offline)
// The forecast is made up unless --live is given.
import { webkit } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { serve } from "./serve.mjs";
import { phoneTests } from "./phone.mjs";

const SHOTS = new URL("./screenshots/", import.meta.url);
mkdirSync(SHOTS, { recursive: true });
const data = (n) => JSON.parse(readFileSync(new URL(`../docs/data/${n}.json`, import.meta.url), "utf8"));
const seasons = data("seasons"), whales = data("whales"), week = data("week"), sky = data("sightings"), coast = data("coast");
const monthly = data("monthly"), world = data("global"), spots = data("destinations"), everyone = [...whales.order, ...whales.world];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const FILES = readFileSync(new URL("../docs/sw.js", import.meta.url), "utf8").match(/const FILES = \[([^\]]*)\]/)[1].split(",").length;
const TALL = [820, 1180], WIDE = [1180, 820];

const LIVE = process.argv.includes("--live");
const sum = (l) => l.reduce((a, b) => a + b, 0);
const file = (n) => new URL(`${n}.png`, SHOTS).pathname.replace(/^\/(\w:)/, "$1");

/** A made-up seven-day forecast in Open-Meteo's own layout, starting today on the Pacific coast. */
const dayOf = (i) => { const d = new Date(`${new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Los_Angeles" }).format()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + i); return d; };
const weekday = (i) => dayOf(i).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
function forecast(kind, marine = false) {
  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => dayOf(i).toISOString().slice(0, 10));
  const time = days.flatMap((d) => Array.from({ length: 24 }, (_, h) => `${d}T${String(h).padStart(2, "0")}:00`));
  const each = (usual, best = usual) => time.map((_, i) => (i > 72 && i < 84 ? best : usual));
  const rough = kind === "windy";
  if (marine) return { hourly_units: { wave_height: "ft" }, hourly: { time, wave_height: kind === "no-waves" ? each(null) : rough ? each(11) : each(3, 2), swell_wave_height: each(2), swell_wave_period: each(12) } };
  return { hourly_units: { visibility: "ft" }, hourly: { time, wind_speed_10m: rough ? each(22) : each(5, 2), wind_gusts_10m: rough ? each(35) : each(8), visibility: each(60000), precipitation_probability: each(kind === "wet" ? 80 : 5), weather_code: each(kind === "foggy" ? 45 : 1) },
    daily: { time: days, sunrise: days.map((d) => `${d}T06:50`), sunset: days.map((d) => `${d}T17:10`) } };
}

const server = await serve(0);
const HOME = `http://localhost:${server.address().port}/whale-watcher/`;
const browser = await webkit.launch();
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(where = "", { size = TALL, opened = true, home = HOME, sw = "block", motion = "no-preference", allow = [], extra, sky = "calm", context = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: sw, reducedMotion: motion, ...context });
  if (opened) await ctx.addInitScript(() => sessionStorage.setItem("opened", "yes"));
  const page = await ctx.newPage();
  const faults = [];
  const ok = (t) => allow.some((a) => t.includes(a)) || t.includes("Service Worker registration blocked by Playwright");
  page.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !ok(m.text())) faults.push(`console: ${m.text()}`); });
  page.on("pageerror", (e) => faults.push(`page error: ${e.message}`));
  page.on("requestfailed", (r) => { if (!ok(r.url())) faults.push(`failed: ${r.url()} ${r.failure()?.errorText}`); });
  page.on("response", (r) => { if (r.status() >= 400 && !ok(r.url())) faults.push(`${r.status()}: ${r.url()}`); });
  page.on("request", (r) => { if (!/^(data|blob):/.test(r.url()) && new URL(r.url()).host !== new URL(home).host && !/^https:\/\/(api|marine-api)\.open-meteo\.com\//.test(r.url())) faults.push(`other domain: ${r.url()}`); });
  page.sky = sky; page.asks = [];
  if (sky !== "live") await ctx.route(/open-meteo\.com/, (r) => {
    const sea = r.request().url().includes("marine"); page.asks.push(r.request().url());
    if (page.sky === "offline") return r.abort();
    if (page.sky === "failed" || (page.sky === "marine-down" && sea)) return r.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, body: "" });
    return r.fulfill({ headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: page.sky === "junk" ? "<html>" : JSON.stringify(forecast(page.sky, sea)) });
  });
  await extra?.(ctx, page);
  await page.goto(home + where);
  page.faults = faults;
  page.done = async () => { await ctx.close(); if (faults.length) throw new Error(faults.join("\n    ")); };
  page.shot = (n, opts = {}) => page.screenshot({ path: file(n), scale: "css", ...opts });
  return page;
}
/** Wait for something that has to be asked for. waitForFunction does not wait for a promise's answer. */
const until = async (p, ask, arg) => { const from = Date.now(); while (!(await p.evaluate(ask, arg))) { if (Date.now() - from > 25000) throw new Error(`never happened: ${ask}`); await sleep(150); } };
const is = (a, b, what) => { if (a !== b) throw new Error(`${what}: expected ${b}, got ${a}`); };
const yes = (v, what) => { if (!v) throw new Error(what); };
const h1 = (p) => p.locator("main h1").first().textContent();
const look = (p) => p.evaluate(() => { const i = document.querySelector(".screen-map").inspect();
  return { ...i, dots: i.dots.map((d) => ({ n: d.n, r: d.r, x: (d.at[0] - i.view.x) * i.view.scale, y: (d.at[1] - i.view.y) * i.view.scale, species: d.tally })) }; });
const settle = async (p) => { await p.waitForFunction(() => document.querySelector(".screen-map")?.inspect?.()?.dots && !document.querySelector(".screen-map").inspect().moving); await sleep(850); };

const globe = (p) => p.evaluate(() => document.querySelector(".screen-global").inspect());
const stored = (p) => p.evaluate(async () => (await import("./js/store.js")).all());
/** Fill in and save the form. */
async function add(p, { species, date, city, number, from, notes, form = true }) {
  if (form) await p.tap(".add");
  await p.selectOption("#f-species", species); await p.fill("#f-date", date); await p.fill("#f-city", city); await p.locator(".found button").first().tap();
  if (number) await p.fill("#f-number", number); if (from) await p.locator(`.seen-from input[value="${from}"]`).tap(); if (notes) await p.fill("#f-notes", notes);
  await p.tap('[type="submit"]'); await p.waitForSelector(".saved:visible");
}
/** Put some saved sightings in place, then open the page afresh. */
async function seed(p, n) {
  await p.evaluate(async (n) => { const { save } = await import("./js/store.js"); const P = [["Avila Beach", "California, United States", 35.18, -120.7318], ["Morro Bay", "California, United States", 35.3658, -120.8499], ["Hermanus", "South Africa", -34.42, 19.23], ["Maui", "Hawaii, United States", 20.8, -156.6]], S = ["gray", "humpback", "southern-right", "humpback", "other"];
    for (let i = 0; i < n; i++) { const [name, region, lat, lon] = P[i % 4], t = new Date(1.7e12 + i * 1e6).toISOString(); await save({ v: 1, id: `seeded-entry-${i}`, species: S[i % 5], date: `202${3 + (i % 3)}-${String(1 + ((i * 5) % 12)).padStart(2, "0")}-1${i % 9}`, number: i % 2 ? i + 1 : null, from: i % 3 ? "boat" : "shore", notes: i % 4 ? "" : "Two adults and a calf close to the pier. Calm water, low swell.", place: { name, region, lat, lon, own: false }, created: t, updated: t }, { fresh: true }); } }, n);
  await p.reload(); await p.waitForSelector(".entries li");
}

/** Open a screen with everything on it: panels open, and saved sightings on Personal Tracking. */
async function ready(r, size) {
  const p = await open(`?date=2027-08-15${r.split(" ")[0]}`, { size });
  if (r.startsWith("#/tracking")) { await p.waitForSelector(".empty"); await seed(p, 7); if (r.endsWith("form")) { await p.tap(".add"); await p.fill("#f-city", "santa"); } }
  if (r === "#/week") { await p.waitForSelector(".day"); for (const b of (await p.locator(".trail").all()).slice(1)) await b.tap(); await p.tap(".how summary"); }
  if (r === "#/global") { await p.waitForSelector(".places-list .spot"); await p.tap(".pick"); }
  return p;
}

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
    await sleep(300); const t = Date.now(); await p.touchscreen.tap(500, 400);
    await p.waitForSelector("#opening", { state: "detached" });
    yes(Date.now() - t < 1200, "skip was slow");
    await p.done();
    const q = await open("", { opened: false, size: WIDE }); await sleep(500); await q.shot("opening-wide"); await q.done();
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
    is(await h1(p), "Most likely this week", "home");
    await p.tap('[data-tab="map"]'); await p.waitForSelector(".living");
    await p.tap('[data-tab="whales"]'); await p.waitForSelector(".gallery");
    await p.tap('.card[href="#/whales/blue"]'); await p.waitForSelector(".portrait"); is(await h1(p), "Blue whale", "whale page");
    await p.tap(".about-link"); await p.waitForSelector(".about"); is(await h1(p), "About this guide", "about");
    await p.goBack(); await p.waitForSelector(".portrait");
    await p.goBack(); await p.waitForSelector(".gallery");
    await p.goBack(); await p.waitForSelector(".living");
    await p.goBack(); await p.waitForSelector(".likely");
    for (const [tab, title] of [["global", "Around the world"], ["tracking", "Personal tracking"]]) { await p.tap(`[data-tab="${tab}"]`); await p.waitForSelector(`.screen-${tab}`); is(await h1(p), title, tab); is(await p.locator('.tabs [aria-current="page"]').getAttribute("data-tab"), tab, "tab"); }
    is((await p.locator(".tabs a").allInnerTexts()).map((t) => t.trim()).join("|"), "This Week|Coast Map|Global|Whales|Personal Tracking", "tabs");
    await p.goBack(); await p.waitForSelector(".screen-global"); await p.goBack(); await p.waitForSelector(".likely");
    await p.goto(`${HOME}#/whales/narwhal`); await p.tap('a[href="#/global?species=narwhal"]'); await p.waitForSelector(".screen-global"); is(await p.locator(".pick-name").innerText(), "Narwhal", "link to a species' global map");
    await p.done();
    const routes = { "#/week": "Most likely this week", "#/global": "Around the world", "#/tracking": "Personal tracking", "#/map": MONTHS[+new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", month: "numeric" }).format() - 1],
      "#/whales": "Whales", "#/about": "About this guide", "#/nonsense": "Most likely this week", ...Object.fromEntries(everyone.map((id) => [`#/whales/${id}`, whales.whales[id].name])) };
    await Promise.all(Object.entries(routes).map(async ([r, title]) => {
      const q = await open(r); await q.waitForSelector("main h1"); await q.reload(); await q.waitForSelector("main h1");
      is(await h1(q), title, `refresh ${r}`); await q.done();
    }));
  },
  async "This Week: the chart is right in all 12 months, with ties and panels"() {
    const step = { Rare: 1, Uncommon: 1.5, Possible: 2, Good: 3, Peak: 4 };
    let ties = 0;
    await Promise.all([0, 1, 2, 3].map(async (part) => {
      const p = await open("", { size: part % 2 ? WIDE : TALL }); await p.waitForSelector(".day");
      for (let m = part * 3; m < part * 3 + 3; m++) {
        await p.goto(`${HOME}?date=2027-${String(m + 1).padStart(2, "0")}-10#/week`); await p.waitForSelector(".trail-row"); await sleep(2300);
        const lvl = (id) => seasons.species[id].months[m], seen = (id) => monthly.species[id].sightings[m];
        const want = ["gray", "humpback", "blue", "fin", "minke", "orca"].map((id, i) => ({ id, i })).sort((a, b) => step[lvl(b.id)] - step[lvl(a.id)] || seen(b.id) - seen(a.id) || a.i - b.i).map((x) => x.id);
        const rows = await p.locator(".trail-row").evaluateAll((l) => l.map((r) => { const i = r.querySelector("img"), w = r.querySelector(".trail-water").getBoundingClientRect(), b = i.getBoundingClientRect();
          return { id: r.querySelector(".trail").getAttribute("aria-controls").slice(6), text: r.querySelector(".trail").innerText, src: i.getAttribute("src"), long: (b.right - w.left) / w.width, inside: b.right <= w.right + 1 && b.left >= w.left - 1, drawn: i.naturalWidth > 0 }; }));
        is(rows.map((r) => r.id).join(), want.join(), `${MONTHS[m]} order`);
        rows.forEach((r, i) => {
          yes(r.text.includes(String(i + 1)) && r.text.includes(whales.whales[r.id].name) && r.text.includes(lvl(r.id)), `${MONTHS[m]} ${r.id} text: ${r.text}`);
          yes(r.src === `img/side/${r.id}.png` && r.drawn && r.inside, `${MONTHS[m]} ${r.id} picture`);
          if (i && step[lvl(r.id)] === step[lvl(rows[i - 1].id)]) { ties++; yes(Math.abs(r.long - rows[i - 1].long) < 0.005, `${MONTHS[m]} equal ratings, unequal bars`); }
          else if (i) yes(r.long < rows[i - 1].long - 0.03, `${MONTHS[m]} ${r.id} bar should be shorter`);
        });
        const text = await p.locator(".likely").innerText();
        yes(!/%/.test(text), "percentage shown"); yes(text.includes("Based on published seasons and past local sightings."), "basis line"); yes(text.includes(`${MONTHS[m]} 10`), "date");
        is(await p.locator(".trail-panel:visible").count(), 1, "only the top panel starts open");
        yes(await p.locator(`#about-${want[0]} img.photo`).isVisible(), "top photo");
        await p.shot(`month-${String(m + 1).padStart(2, "0")}`);
        for (const id of want.slice(1)) await p.tap(`[aria-controls="about-${id}"]`);
        for (const id of want) {
          const words = await p.locator(`#about-${id}`).innerText();
          for (const s of [week.whales[id].now[m], week.whales[id].seen, week.whales[id].look, `More viewing details on the ${whales.whales[id].name.toLowerCase()}`]) yes(words.includes(s), `${MONTHS[m]} ${id} panel lacks: ${s}`);
          is(await p.locator(`#about-${id} .button`).getAttribute("href"), `#/whales/${id}`, "panel link");
        }
        if (m === 0 || m === 7) await p.shot(`month-${String(m + 1).padStart(2, "0")}-panels`, { fullPage: true });
        await p.tap(`[aria-controls="about-${want[0]}"]`); is(await p.locator(`#about-${want[0]}`).isVisible(), false, "panel closes");
      }
      await p.done();
    }));
    yes(ties > 5, "ties were not tested"); return `${ties} ties`;
  },
  async "forecast: limits behind the ratings"() {
    const p = await open();
    const got = await p.evaluate(async () => {
      const { rateHalf } = await import("./js/forecast.js"); const rules = await (await fetch("data/forecast.json")).json();
      const rate = (wind, waves, { vis = 60000, code = 1, rain = 0 } = {}) => { const time = ["2027-01-05T08:00", "2027-01-05T09:00"], two = (v) => [v, v];
        return rateHalf({ weather: { hourly_units: { visibility: "ft" }, hourly: { time, wind_speed_10m: two(wind), wind_gusts_10m: two(wind), visibility: two(vis), weather_code: two(code), precipitation_probability: two(rain) } }, marine: { hourly_units: { wave_height: "ft" }, hourly: { time, wave_height: two(waves), swell_wave_period: two(9) } } }, "2027-01-05T07:00", "2027-01-05T12:00", rules).name; };
      return [rate(7, 4), rate(8, 4), rate(7, 5), rate(12, 6), rate(13, 6), rate(12, 7), rate(17, 9), rate(18, 1), rate(1, 10),
        rate(5, 3, { code: 45 }), rate(5, 3, { code: 48 }), rate(5, 3, { vis: 10000 }), rate(5, 3, { vis: 10600 }), rate(5, 3, { rain: 61 }), rate(5, 3, { rain: 60 }), rate(16, 3, { code: 45 }), rate(30, 3, { code: 45 }), rate(5, null), rate(null, 5), rate(null, null)].join();
    });
    is(got, "Excellent,Good,Good,Good,Fair,Fair,Fair,Poor,Poor,Good,Good,Good,Excellent,Good,Excellent,Poor,Poor,Excellent,Good,", "ratings");
    await p.done();
  },
  async "forecast: calm, windy, foggy, wet, partly missing"() {
    const best = weekday(3);
    await Promise.all([["calm", `Best conditions: ${best} morning, nearly calm and 2 ft waves.`, "Excellent", null], ["windy", "No day in this forecast is rated Good or better.", "Poor", "Strong wind, 22 mph, gusts to 35"],
      ["foggy", "Best conditions:", "Good", "Fog likely"], ["wet", "Best conditions:", "Good", "rain likely"], ["no-waves", "Best conditions:", "Excellent", "Some wind or wave values are missing"], ["marine-down", "Best conditions:", "Excellent", "The wave forecast did not load, so ratings use wind only."]].map(async ([kind, line, grade, also], i) => {
      const p = await open("", { sky: kind, size: i % 2 ? WIDE : TALL, allow: ["open-meteo", "Failed to load"] }); await p.waitForSelector(".day");
      const text = await p.locator(".ahead").innerText();
      yes(text.includes(line), `${kind}: ${text.slice(0, 260)}`); if (also) yes(text.includes(also), `${kind} lacks "${also}"`);
      is(await p.locator(".day").count(), 7, "days"); is(await p.locator(".best-half").count(), 1, "one best half-day");
      yes((await p.locator(".grade").allInnerTexts()).every((t) => t === grade), `${kind} grades`);
      yes(text.includes("This rates how easy it is to see whales, not whether whales will be present. Not for boating safety."), "caution"); yes(text.includes("Weather data by Open-Meteo.com"), "credit");
      await p.locator(".ahead").screenshot({ path: file(`forecast-${kind}`), scale: "css" }); await p.done();
    }));
  },
  async "forecast: the real one (only with --live)"() {
    if (!LIVE) return "skipped";
    const said = [];
    await Promise.all(data("forecast").places.map(async ({ id, name }, i) => {
      const p = await open("", { sky: "live", size: i % 2 ? WIDE : TALL, extra: (c) => c.addInitScript((v) => localStorage.setItem("forecast-place", JSON.stringify(v)), id) }); await p.waitForSelector(".day");
      const text = await p.locator(".ahead").innerText(); yes(!text.includes("not available") && !text.includes("missing") && !text.includes("Not enough data"), `${name} has gaps`); is(await p.locator(".day").count(), 7, "days"); is(await p.locator('.places [aria-pressed="true"]').innerText(), name, "place");
      said.push(`${name}: ${await p.locator(".best-line").innerText()}`); await p.locator(".ahead").screenshot({ path: file(`forecast-live-${id}`), scale: "css" }); await p.done();
    }));
    return said.join(" | ");
  },
  async "forecast: failed, offline and old"() {
    const allow = ["open-meteo", "Failed to load", "Forecast", "due to"];
    await Promise.all([["failed", null, "The forecast could not load.", 0], ["offline", null, "The forecast could not load.", 0], ["offline", 3, "Could not update. This is the forecast from", 1], ["failed", 30, "more than a day old, so its ratings are hidden", 0], ["junk", null, "The forecast could not load.", 0]].map(async ([kind, age, line, grades], i) => {
      const p = await open("", { sky: kind, allow, size: i % 2 ? WIDE : TALL, extra: (c) => age && c.addInitScript(([v]) => localStorage.setItem("forecast:san-simeon", v), [JSON.stringify({ time: Date.now() - age * 3600e3, weather: forecast("calm"), marine: forecast("calm", true) })]) });
      await p.waitForFunction((t) => document.querySelector(".ahead")?.innerText.includes(t), line);
      is(await p.locator(".grade").count() > 0, !!grades, `${kind} ${age} ratings`); is(await p.locator(".trail-row").count(), 6, "chart still works");
      await p.locator(".ahead").screenshot({ path: file(`forecast-${kind}-${age || "none"}`), scale: "css" });
      if (kind === "failed" && !age) { p.sky = "calm"; await p.tap(".retry"); await p.waitForSelector(".day"); }
      await p.done();
    }));
  },
  async "forecast: location is remembered, and refreshes after an hour"() {
    const p = await open(); await p.waitForSelector(".day"); is(p.asks.length, 2, "first requests");
    yes(p.asks.every((u) => u.includes("timezone=America%2FLos_Angeles") && u.includes("forecast_days=7")), "request settings");
    await p.tap('.places [data-id="morro-bay"]'); await p.waitForFunction(() => document.querySelector('.places [data-id="morro-bay"]').getAttribute("aria-pressed") === "true" && document.querySelector(".day"));
    await sleep(300); is(p.asks.length, 4, "second location"); yes(p.asks[3].includes("35.36"), "location used");
    await p.reload(); await p.waitForSelector(".day"); is(await p.locator('.places [aria-pressed="true"]').innerText(), "Morro Bay", "remembered"); is(p.asks.length, 4, "a recent forecast is not fetched again");
    const show = () => p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await show(); await sleep(300); is(p.asks.length, 4, "still recent");
    await p.evaluate(() => { const k = "forecast:morro-bay", d = JSON.parse(localStorage.getItem(k)); d.time -= 61 * 60e3; localStorage.setItem(k, JSON.stringify(d)); });
    await show(); await sleep(500); is(p.asks.length, 6, "refreshed on return after an hour"); await p.done();
  },
  async "global: all 14 species, every month"() {
    await Promise.all([0, 1, 2, 3].map(async (part) => {
      const p = await open("#/global"); await p.waitForFunction(() => document.querySelector(".screen-global")?.inspect?.().view);
      if (!part) is(await p.locator(".pick-name").innerText(), "Humpback whale", "starts with humpback");
      for (const id of everyone.filter((_, i) => i % 4 === part)) {
        await p.tap(".pick"); await p.tap(`.species [data-species="${id}"]`);
        const g = world.species[id];
        const check = async (counts, what) => {
          is(await p.locator(".when p").innerText(), `${sum(counts).toLocaleString("en-US")} record${sum(counts) === 1 ? "" : "s"}`, `${id} ${what}`);
          const { cells } = await globe(p), found = new Map(cells.map((c) => [c.id, c.n]));
          is(found.size, counts.filter(Boolean).length, `${id} ${what} cells`); yes(g.cells.every((c, i) => (found.get(c) || 0) === counts[i]), `${id} ${what} counts`);
        };
        for (let m = 0; m < 12; m++) { await p.tap(`[data-month="${m}"]`); await check(g.months[m], MONTHS[m]);
          const want = spots.places.filter((d) => d.species.some((s) => s.id === id && s.months.includes(m + 1))).map((d) => d.id).join();
          is((await p.locator(".places-list .spot").evaluateAll((l) => l.map((x) => x.dataset.spot))).join(), want, `${id} ${MONTHS[m]} destinations`); }
        await p.tap(".allyear"); await check(g.year, "all year"); await sleep(750); await p.locator(".globe").screenshot({ path: file(`global-${id}`), scale: "css" }); await p.tap(".allyear");
      }
      await p.done();
    }));
  },
  async "global: regions, slider, playing"() {
    const p = await open("?date=2027-07-10#/global", { size: WIDE }); const still = async () => { await p.waitForFunction(() => { const i = document.querySelector(".screen-global")?.inspect?.(); return i?.view && !i.moving; }); await sleep(800); };
    await still(); is(await p.locator(".when h2").innerText(), "July", "opens on this month");
    for (const id of ["north-pacific", "north-atlantic", "southern-ocean", "australia-nz", "world"]) {
      await p.tap(`[data-region="${id}"]`); await p.waitForFunction((v) => document.querySelector(".screen-global").inspect().view === v, id); await still();
      is(await p.locator('.regions [aria-pressed="true"]').getAttribute("data-region"), id, "region button");
      const { cells, size } = await globe(p); yes(cells.some((c) => c.at[0] > 0 && c.at[0] < size[0] && c.at[1] > 0 && c.at[1] < size[1]), `${id} shows cells`);
      await p.shot(`global-region-${id}`);
    }
    await p.locator(".slider input").fill("1"); is(await p.locator(".when h2").innerText(), "February", "slider");
    await p.tap('[data-month="10"]'); await p.tap(".play"); const seen = [], from = Date.now();
    while (Date.now() - from < 5300) { const t = await p.locator(".when h2").innerText(); if (seen.at(-1) !== t) seen.push(t); await sleep(60); }
    is(seen.slice(0, 4).join(), "November,December,January,February", "playing"); await p.tap(".play"); const held = await p.locator(".when h2").innerText(); await sleep(1800); is(await p.locator(".when h2").innerText(), held, "pause");
    await p.done();
  },
  async "global: tapping cells and destination marks"() {
    const counts = [];
    await Promise.all([TALL, WIDE].map(async (size) => {
      const tag = size === TALL ? "tall" : "wide", p = await open("?date=2027-02-10#/global", { size });
      const still = async () => { await p.waitForFunction(() => { const i = document.querySelector(".screen-global")?.inspect?.(); return i?.view && !i.moving; }); await sleep(800); };
      await still(); let tried = 0;
      for (const region of ["world", "north-pacific", "southern-ocean"]) {
        await p.tap(`[data-region="${region}"]`); await still();
        const s = await globe(p), box = await p.locator(".globe").boundingBox();
        const clear = s.cells.filter((c) => c.at[0] > 20 && c.at[0] < s.size[0] - 20 && c.at[1] > 20 && c.at[1] < s.size[1] - 70 && s.pins.every((d) => !d.at || Math.hypot(d.at[0] - c.at[0], d.at[1] - c.at[1]) > 40));
        for (const c of clear.filter((_, i) => i % Math.ceil(clear.length / 5) === 0)) {
          await p.touchscreen.tap(box.x + c.at[0], box.y + c.at[1]); const text = await p.locator(".told").innerText();
          const chosen = (await globe(p)).chosen.cell, hit = s.cells.find((x) => x.id === chosen), far = (x) => Math.hypot(x.at[0] - c.at[0], x.at[1] - c.at[1]); yes(far(hit) < 1, "nearest cell is chosen");
          for (const t of [world.areas[world.names[chosen]], "Humpback whale, February", `${hit.n.toLocaleString("en-US")} record`]) yes(text.includes(t), `cell panel lacks ${t}: ${text}`); tried++;
          const over = await p.evaluate(([x, y]) => { const b = document.querySelector(".globe").getBoundingClientRect(), t = document.querySelector(".told").getBoundingClientRect(); return x + b.left > t.left && x + b.left < t.right && y + b.top > t.top && y + b.top < t.bottom; }, c.at); yes(!over, "cell is hidden under its panel"); if (c !== clear.at(-1)) await p.tap(".told .close");
        }
        await sleep(200); await p.locator(".globe").screenshot({ path: file(`global-cell-${region}-${tag}`), scale: "css" }); if (await p.locator(".told").isVisible()) await p.tap(".told .close"); is(await p.locator(".told").isVisible(), false, "cell panel closes");
      }
      await p.tap('[data-region="world"]'); await still(); const s = await globe(p), box = await p.locator(".globe").boundingBox(), pin = s.pins.find((d) => d.at);
      await p.touchscreen.tap(box.x + pin.at[0], box.y + pin.at[1]); yes((await p.locator(".told").innerText()).includes(spots.places.find((d) => d.id === pin.id).name), "tapping a destination mark");
      await p.done(); counts.push(tried);
    }));
    yes(sum(counts) > 15, "too few cells tried"); return `${sum(counts)} cells`;
  },
  async "global: every destination moves the map there"() {
    const used = {};
    await Promise.all([[TALL, 0], [WIDE, 1], [TALL, 2], [WIDE, 3]].map(async ([size, part]) => {
      const p = await open("?date=2027-02-10#/global", { size });
      const still = async () => { await p.waitForFunction(() => { const i = document.querySelector(".screen-global")?.inspect?.(); return i?.view && !i.moving; }); await sleep(500); };
      await still(); await p.tap('[data-list="all"]'); is(await p.locator(".places-list .spot").count(), spots.places.length, "all destinations");
      for (const d of spots.places.filter((_, i) => i % 4 === part)) {
        await p.waitForFunction(() => { const y = scrollY, was = window.lastY; window.lastY = y; return y === was; }, null, { polling: 150 }); await p.tap(`.spot[data-spot="${d.id}"] .button`);
        await p.waitForFunction((id) => document.querySelector(".screen-global").inspect().chosen?.spot?.id === id, d.id); await still();
        const region = await p.locator('.regions [aria-pressed="true"]').getAttribute("data-region"); used[region] = (used[region] || 0) + 1;
        yes({ world: true, "southern-ocean": d.lat < -55, "australia-nz": d.lat < 0, "north-pacific": d.lat > 0 && (d.lon < -100 || d.lon > 100), "north-atlantic": d.lat > 0 && d.lon > -100 && d.lon < 60 }[region], `${d.id} opened ${region}`);
        const g = await globe(p), at = g.pins.find((x) => x.id === d.id).at;
        yes(at && at[0] > 15 && at[0] < g.size[0] - 15 && at[1] > 15 && at[1] < g.size[1] - 15, `${d.id} is not on screen: ${at}`); yes((await p.locator(".told").innerText()).includes(d.name), `${d.id} name`);
        const under = await p.evaluate(([x, y]) => { const b = document.querySelector(".globe").getBoundingClientRect(), t = document.querySelector(".told").getBoundingClientRect(); return x + b.left > t.left && x + b.left < t.right && y + b.top > t.top && y + b.top < t.bottom; }, at); yes(!under, `${d.id} is hidden under its own panel`);
        if (["hermanus", "maui", "husavik", "tonga"].includes(d.id)) await p.shot(`global-place-${d.id}`);
      }
      await p.done();
    }));
    return Object.entries(used).map((x) => x.join(" ")).join(", ");
  },
  async "tracking: add, check, edit, delete, undo and filter"() {
    const p = await open("#/tracking"); await p.waitForSelector(".empty:visible"); await p.shot("tracking-empty"); const today = await p.evaluate(() => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); });
    await p.tap(".add"); is(await p.locator("#f-date").inputValue(), today, "date defaults to today"); is(await p.locator("#f-date").getAttribute("max"), today, "latest date");
    is(await p.locator("#f-species option").count(), 16, "14 species, other, and a prompt");
    await p.tap('[type="submit"]'); yes((await p.locator(".entry").innerText()).includes("Choose a species") && (await p.locator(".entry").innerText()).includes("Enter a city or place"), "missing answers"); await p.shot("tracking-form-errors");
    await p.locator("#f-date").evaluate((e) => { e.removeAttribute("max"); e.value = "2099-01-01"; }); await p.tap('[type="submit"]'); yes((await p.locator(".entry").innerText()).includes("cannot be in the future"), "future date refused");
    await p.locator("#f-city").tap(); is((await p.locator(".found button strong").allInnerTexts()).slice(0, 3).join(), "San Simeon,Cambria,Cayucos", "local towns first");
    await p.fill("#f-city", "portland"); yes((await p.locator(".found").innerText()).includes("Oregon, United States") && (await p.locator(".found").innerText()).includes("Maine, United States"), "duplicates are told apart"); await p.shot("tracking-search");
    await p.tap("#f-city"); await p.keyboard.press("Escape"); await add(p, { species: "gray", date: "2026-01-15", city: "Avila Beach", number: "3", from: "boat", notes: '<img src=x onerror="window.bad=1"> <b>two</b>\nlines', form: false });
    const first = await p.locator(".entries li").innerText(); for (const t of ["Gray whale", "January 15, 2026", "Avila Beach, California", "3 seen from a boat", '<img src=x onerror="window.bad=1"> <b>two</b>']) yes(first.includes(t), `entry lacks ${t}: ${first}`);
    is(await p.evaluate(() => window.bad), undefined, "notes ran as HTML"); is(await p.locator(".entries img, .entries b").count(), 0, "notes became HTML");
    await add(p, { species: "humpback", date: "2025-07-04", city: "Hermanus" }); await add(p, { species: "other", date: "2025-07-05", city: "Tokyo", from: "shore" }); is((await stored(p)).length, 3, "saved entries");
    const tiles = await p.locator(".tiles").innerText(); for (const t of ["2 of 14", "July 4, 2025", "January 15, 2026"]) yes(tiles.includes(t), `summary lacks ${t}`); is((await p.locator(".by-month b").allInnerTexts()).join("|"), "1||||||2|||||", "by month");
    await p.locator(".entries li").first().locator(".edit").tap(); is(await p.locator("#f-city").inputValue(), "Avila Beach, California, United States", "edit fills the form"); await p.selectOption("#f-species", "blue"); await p.tap('[type="submit"]'); await p.waitForSelector(".saved:visible");
    yes((await p.locator(".saved").innerText()).includes("Changes saved"), "edit confirmed"); yes((await p.locator(".entries li").first().innerText()).includes("Blue whale"), "edit shows"); is((await stored(p)).length, 3, "edit does not double");
    await p.selectOption('[data-filter="species"]', "humpback"); is(await p.locator(".entries li").count(), 1, "species filter"); await p.selectOption('[data-filter="year"]', "2026"); is(await p.locator(".entries li").count(), 0, "both filters"); await p.selectOption('[data-filter="species"]', ""); is(await p.locator(".entries li").count(), 1, "year filter"); await p.selectOption('[data-filter="year"]', "");
    const row = p.locator(".entries li").first(); await row.locator(".delete").tap(); await p.shot("tracking-delete", { fullPage: true }); await p.tap(".no"); is((await stored(p)).length, 3, "keep"); await row.locator(".delete").tap(); await p.tap(".yes"); await p.waitForSelector(".toast:visible"); is((await stored(p)).length, 2, "deleted"); await p.shot("tracking-undo");
    await p.tap(".toast .button"); await p.waitForFunction(() => document.querySelectorAll(".entries li").length === 3); is((await stored(p)).length, 3, "undo"); await p.reload(); await p.waitForSelector(".entries li"); is(await p.locator(".entries li").count(), 3, "still there after a reload"); await p.done();
  },
  async "tracking: a custom place on either map, and tapping marks"() {
    await Promise.all([TALL, WIDE].map(async (size) => {
      const tag = size === TALL ? "tall" : "wide", p = await open("#/tracking", { size }); await p.tap(".add"); await p.selectOption("#f-species", "minke"); await p.fill("#f-city", "Hidden Cove"); await p.tap(".own"); await p.waitForFunction(() => document.querySelector(".screen-tracking").inspect().picker); await sleep(1300);
      await p.tap('[type="submit"]'); yes((await p.locator(".entry").innerText()).includes("Tap the map to set this place"), "place must be set");
      const frame = p.locator(".choose-frame"), tapAt = async (fx, fy) => { await frame.scrollIntoViewIfNeeded(); const b = await frame.boundingBox(); await p.touchscreen.tap(b.x + b.width * fx, b.y + b.height * fy); await sleep(400); };
      await tapAt(0.45, 0.55); let { mark } = await p.evaluate(() => document.querySelector(".screen-tracking").inspect().picker); yes(mark && mark.lat > 34.5 && mark.lat < 36 && mark.lon > -122.6 && mark.lon < -120, `coast place ${JSON.stringify(mark)}`); await p.shot(`tracking-place-coast-${tag}`);
      await p.tap(".choose-frame [data-map='world']"); await sleep(900); await tapAt(0.31, 0.62); await sleep(300); await tapAt(0.5, 0.5); ({ mark } = await p.evaluate(() => document.querySelector(".screen-tracking").inspect().picker)); yes(mark && mark.lat < -10 && mark.lat > -45 && mark.lon > 110 && mark.lon < 160, `world place should be near Australia: ${JSON.stringify(mark)}`); await p.shot(`tracking-place-world-${tag}`);
      await p.tap('[type="submit"]'); await p.waitForSelector(".saved:visible"); const [e] = await stored(p); is(e.place.name, "Hidden Cove", "name kept"); is(e.place.own, true, "own place"); is(e.place.lat, mark.lat, "position kept");
      await add(p, { species: "gray", date: "2026-02-02", city: "Morro Bay" }); await add(p, { species: "orca", date: "2026-03-02", city: "Morro Bay" }); await sleep(900);
      const map = p.locator(".track-map"); await map.scrollIntoViewIfNeeded(); await p.tap(".track-map [data-map='coast']"); await sleep(500); const b = await map.boundingBox(), { dots } = await p.evaluate(() => document.querySelector(".screen-tracking").inspect().map), d = dots.find((x) => x.n === 2);
      yes(d, "two sightings share a mark"); await p.touchscreen.tap(b.x + d.at[0], b.y + d.at[1]); await sleep(300); const text = await p.locator(".tapped").innerText(); yes(text.includes("Gray whale") && text.includes("Orca"), `mark panel: ${text}`); await p.shot(`tracking-map-${tag}`); await p.done();
    }));
  },
  async "tracking: backup, restore, restore twice and damaged files"() {
    const p = await open("#/tracking", { allow: ["Failed to load"] }); await p.waitForSelector(".empty"); is(await p.locator(".do-backup").isDisabled(), true, "nothing to back up yet"); await seed(p, 9); await p.waitForFunction(() => document.querySelectorAll(".entries li").length === 9);
    const words = (await p.locator(".safe").innerText()); yes(words.includes("stay on this iPad") && words.includes("deleting the app may erase them"), "backup explanation");
    await p.evaluate(() => { Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true }); }); const [down] = await Promise.all([p.waitForEvent("download"), p.locator(".safe .do-backup").tap()]); const text = readFileSync(await down.path(), "utf8"); yes(/^whale-sightings-\d{4}-\d\d-\d\d\.json$/.test(down.suggestedFilename()), "file name"); is(JSON.parse(text).sightings.length, 9, "backup holds everything");
    await p.evaluate(() => { Object.defineProperty(navigator, "canShare", { value: () => true, configurable: true }); Object.defineProperty(navigator, "share", { value: async (d) => { window.shared = [d.files[0].name, await d.files[0].text()]; }, configurable: true }); }); await p.locator(".safe .do-backup").tap(); await p.waitForFunction(() => window.shared); is(JSON.parse((await p.evaluate(() => window.shared))[1]).sightings.length, 9, "share sheet file");
    const put = async (body) => { await p.locator(".backup-words").evaluate((e) => { e.textContent = ""; }); await p.setInputFiles(".do-restore", { name: "b.json", mimeType: "application/json", buffer: Buffer.from(body) }); await p.waitForFunction(() => document.querySelector(".backup-words").textContent); return p.locator(".backup-words").innerText(); };
    yes((await put(text)).includes("0 sightings added. 9 already here."), "restoring over the same entries");
    await p.evaluate(async () => { const s = await import("./js/store.js"); for (const e of await s.all()) await s.remove(e.id); }); await p.reload(); await p.waitForSelector(".empty:visible"); yes((await put(text)).startsWith("9 sightings added."), "restore"); is(await p.locator(".entries li").count(), 9, "restored list"); yes((await put(text)).includes("0 sightings added. 9 already here."), "restoring twice"); is((await stored(p)).length, 9, "no duplicates");
    const file = JSON.parse(text), one = file.sightings[0]; const before = JSON.stringify(await stored(p));
    for (const [bad, say] of [[text.slice(0, 400), "damaged"], ["", "damaged"], ["[]", "not a sightings backup"], ['{"kind":"other"}', "not a sightings backup"], [JSON.stringify({ ...file, format: 99 }), "newer version"], [JSON.stringify({ ...file, sightings: [{ x: 1 }, null, { ...one, id: "bad-date-1", date: "2026-02-31" }] }), "None of the entries"]]) { const got = await put(bad); yes(got.includes(say) && got.includes("Nothing was changed"), `damaged file: ${got}`); is(JSON.stringify(await stored(p)), before, "saved entries untouched"); }
    const mixed = await put(JSON.stringify({ ...file, sightings: [{ ...one, id: "new-entry-1", notes: "<script>window.bad=1</script><img src=x onerror=window.bad=1>", place: { ...one.place, name: "<b>Cove</b>" }, extra: "x" }, { ...one, id: "bad-entry-1", species: "<b>" }] })); yes(mixed.includes("1 sighting added.") && mixed.includes("1 entry could not be read and was skipped."), `mixed file: ${mixed}`);
    is(await p.evaluate(() => window.bad), undefined, "restored text ran"); is(await p.locator(".entries b, .entries script, .entries img").count(), 0, "restored text became HTML"); is((await stored(p)).find((e) => e.id === "new-entry-1").extra, undefined, "unknown fields dropped"); await p.done();
  },
  async "tracking: suggests a backup once after 10, and says when a save fails"() {
    const p = await open("#/tracking", { allow: ["Save failed", "full"] }); await seed(p, 9); await p.waitForFunction(() => document.querySelectorAll(".entries li").length === 9); await add(p, { species: "fin", date: "2026-05-05", city: "Cambria" }); yes((await p.locator(".saved").innerText()).includes("You have added 10 sightings"), "suggestion after 10"); await p.shot("tracking-suggest"); await add(p, { species: "fin", date: "2026-05-06", city: "Cambria" }); is(await p.locator(".suggest").count(), 0, "suggested only once");
    await p.evaluate(() => { IDBObjectStore.prototype.put = function () { throw new DOMException("full", "QuotaExceededError"); }; }); await p.tap(".add"); await p.selectOption("#f-species", "sei"); await p.fill("#f-city", "Cayucos"); await p.locator(".found button").first().tap(); await p.fill("#f-notes", "keep me"); await p.tap('[type="submit"]'); await p.waitForSelector(".form-wrong:visible");
    yes((await p.locator(".form-wrong").innerText()).includes("was not saved") && (await p.locator(".form-wrong").innerText()).includes("out of storage"), "clear error"); is(await p.locator("#f-notes").inputValue(), "keep me", "form is kept"); is(await p.locator(".saved").isVisible(), false, "no false success"); await p.shot("tracking-failed"); is((await stored(p)).length, 11, "nothing half saved"); await p.done();
  },
  async "words: nothing left of the old tone or the shore spots"() {
    const old = /lucky|meet the|puff of mist|somebody|great traveler|slurp|\bspout|where to watch|stand to see|boardwalk|maps\.apple|friendly|whales make their own|\bTODO\b|undefined|\bNaN\b|![\s"”]|!$/im;
    const routes = ["#/week", "#/map", "#/global", "#/tracking", "#/whales", "#/about", ...everyone.map((id) => `#/whales/${id}`)], links = new Set(), known = new Set(routes);
    await Promise.all([0, 1, 2, 3].map(async (part) => { const p = await open(); for (const r of routes.filter((_, i) => i % 4 === part)) { await p.goto(`${HOME}${r}`); await p.waitForSelector("main h1"); await sleep(700);
      const all = await p.evaluate(() => [document.title, document.body.innerText, ...[...document.querySelectorAll("[alt],[aria-label],[placeholder]")].flatMap((e) => ["alt", "aria-label", "placeholder"].map((a) => e.getAttribute(a) || ""))]); for (const t of all) { const hit = t.match(old); yes(!hit, `${r}: "${hit?.[0]}" in "${t.slice(Math.max(0, hit?.index - 40), hit?.index + 40)}"`); }
      (await p.locator('a[href^="#"]').evaluateAll((l) => l.map((a) => a.getAttribute("href")))).forEach((h) => links.add(h.split("?")[0])); } await p.done(); }));
    links.forEach((l) => yes(known.has(l), `link to an unknown page: ${l}`));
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
    await Promise.all(everyone.map(async (id) => {
      const p = await open(`?date=2027-03-05#/whales/${id}`); const w = whales.whales[id], local = whales.order.includes(id);
      await p.waitForSelector(local ? ".minimap-words .button" : `a[href="#/global?species=${id}"]`);
      const text = await p.locator("main").innerText();
      for (const s of [w.name, w.latin, w.range, ...Object.values(w.view), ...Object.values(w.facts), ...w.confused, ...w.notable].map((x) => x.text || x)) yes(text.includes(s), `${id} lacks: ${String(s).slice(0, 80)}`);
      is(Object.keys(w.facts).length, 13, `${id} facts`); yes(w.notable.length >= 5 && w.notable.length <= 8, `${id} notable facts`);
      for (const f of [...Object.values(w.facts), ...Object.values(w.view), ...w.notable, ...w.confused]) if (!f.from?.length) yes(f === w.view.months || /not |no /i.test(f.text), `${id} has a fact without a source: ${f.text}`);
      yes(/Photo:/.test(text), `${id} credit: ${JSON.stringify(await p.locator(".credit").allInnerTexts())}`); is(await p.locator(".portrait .photo-missing").count(), 0, "photo");
      if (local) {
        yes((await p.locator(".ring").getAttribute("aria-label")).includes(`March: ${seasons.species[id].months[2]}`), `${id} ring`);
        if (w.few) yes(text.includes(w.few.split("{n}")[1]), `${id} says records are few`);
        if (id === "orca") yes(text.includes("Possible in any month, but not predictable"), "orca note");
        await p.tap(".minimap-words .button"); await settle(p);
        is((await look(p)).dots.reduce((t, d) => t + d.n, 0), sky.sightings.filter((s) => s.species === id).length, `${id} big map link`);
      }
      await p.done();
    }));
  },
  async "works offline after the first visit"() {
    const own = await serve(0); const home = `http://localhost:${own.address().port}/whale-watcher/`;
    const p = await open("?date=2027-08-15", { home, sw: "allow" });
    await p.evaluate(() => navigator.serviceWorker.ready);
    await until(p, async (FILES) => { const k = await caches.keys(); return k.length && (await (await caches.open(k[0])).keys()).length === FILES && navigator.serviceWorker.controller; }, FILES);
    own.closeAllConnections(); await new Promise((r) => own.close(r));
    p.sky = "offline"; p.removeAllListeners("requestfailed"); p.removeAllListeners("console");
    for (const [r, q] of [["#/week", ".likely h1"], ["#/map", ".living .dots"], ["#/global", ".globe"], ["#/whales", ".gallery"], ["#/whales/orca", ".minimap-words .button"], ["#/whales/narwhal", ".portrait"], ["#/about", ".about"]]) {
      await p.goto(`${home}?date=2027-08-15${r}`); await p.reload(); await p.waitForSelector(q);
      await sleep(900);
      const broken = await p.locator("main img").evaluateAll((l) => l.filter((i) => i.complete && !i.naturalWidth).length);
      is(broken + await p.locator(".photo-missing, .sorry").count(), 0, `${r} pictures offline`);
      if (r === "#/map") { await settle(p); yes((await look(p)).dots.length > 5, "offline dots"); await p.shot("offline-map"); }
      if (r === "#/week") { yes((await p.locator(".ahead").innerText()).includes("Forecast updated"), "last forecast offline"); await p.shot("offline-week"); }
      if (r === "#/global") { for (const v of ["southern-ocean", "north-atlantic", "australia-nz", "north-pacific"]) { await p.tap(`[data-region="${v}"]`); await p.waitForFunction((x) => document.querySelector(".screen-global").inspect().view === x, v); } await sleep(900); yes((await globe(p)).cells.length > 20, "offline cells"); await p.shot("offline-global"); }
    }
    await p.goto(`${home}#/tracking`); await p.reload(); await p.waitForSelector(".empty:visible"); await add(p, { species: "gray", date: "2026-01-20", city: "Tokyo" }); await p.reload(); await p.waitForSelector(".entries li"); is((await stored(p)).length, 1, "saved while offline");
    await p.done();
  },
  async "updates arrive, old copies go, and a slow network falls back"() {
    let slow = false, bumped = false;
    const own = await serve(0, (rel, body) => {
      if (rel === "sw.js" && bumped) return String(body).replace(/const VERSION = \d+/, "const VERSION = 9999");
      if (rel === "data/week.json" && bumped) return String(body).replace("Based on published", "Updated: based on published");
      return body;
    }, () => (slow ? sleep(9000) : null));
    const home = `http://localhost:${own.address().port}/whale-watcher/`;
    const p = await open("", { home, sw: "allow" });
    await p.waitForFunction(() => navigator.serviceWorker.controller);
    await p.goto(`${home}#/tracking`); await p.waitForSelector(".empty"); await seed(p, 5); const before = JSON.stringify(await stored(p));
    bumped = true; await p.goto(`${home}?again#/week`); await p.waitForSelector(".likely .quiet");
    yes((await p.locator(".likely .quiet").innerText()).startsWith("Updated:"), "update shows on the next online visit");
    await until(p, async () => (await caches.keys()).join() === "whale-watcher-9999");
    is(JSON.stringify(await stored(p)), before, "saved sightings survive an update");
    slow = true; const t = Date.now(); await p.goto(`${home}#/week`); await p.reload(); await p.waitForSelector(".likely h1");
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
    await p.goto(`${HOME}?m=1#/global`); await p.waitForFunction(() => document.querySelector(".screen-global")?.inspect?.().view); await p.tap('[data-region="north-pacific"]'); await p.waitForFunction(() => document.querySelector(".screen-global").inspect().view === "north-pacific"); is((await globe(p)).moving, false, "region change is instant");
    const c = await p.locator(".cells").evaluate((x) => x.toDataURL()); await sleep(400); yes(c === await p.locator(".cells").evaluate((x) => x.toDataURL()), "cells stay still");
    await p.goto(`${HOME}#/week`); await p.waitForSelector(".likely");
    const bar = () => p.locator(".trail-row img").first().evaluate((i) => i.getBoundingClientRect().right); const at = await bar(); await sleep(500); is(await bar(), at, "bars do not move");
    const moving = await p.evaluate(() => document.getAnimations().filter((x) => x.playState === "running").map((x) => `${x.animationName || x.transitionProperty} on ${x.effect.target.className}`).join());
    is(moving, "", "running animations"); await p.done();
    const q = await open("", { motion: "reduce", opened: false }); await q.waitForSelector("#opening", { state: "detached", timeout: 4000 }); await q.done();
  },
  async "animations pause while hidden"() {
    const p = await open("#/week"); await p.waitForSelector(".likely"); await sleep(600);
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
    down = false; await p.tap("#again"); await p.waitForSelector(".likely");
    await p.goto(`${HOME}#/whales/gray`); await p.waitForSelector(".photo-missing"); await sleep(600); await p.shot("photo-missing");
    await p.done();
  },
  async "sizes: taps at least 48px, words at least 18px, nothing cut off"() {
    for (const size of [TALL, WIDE]) await Promise.all(["#/week", "#/map", "#/global", "#/whales", "#/whales/minke", "#/whales/sperm", "#/tracking", "#/tracking form", "#/about"].map(async (r) => {
      const p = await ready(r, size); await p.waitForSelector("main h1"); await sleep(1200);
      const bad = await p.evaluate(() => {
        const out = [];
        document.querySelectorAll("a, button, summary, input:not(.hidden-words), select, textarea").forEach((e) => { if (e.closest("small, .from, .credit, .weather-credit, p")) return; const b = e.getBoundingClientRect(); if (b.width && getComputedStyle(e).visibility !== "hidden" && (b.height < 47.5 || b.width < 44)) out.push(`small tap ${e.textContent.trim().slice(0, 30)} ${b.width | 0}x${b.height | 0}`); });
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) { const e = walk.currentNode.parentElement; if (!walk.currentNode.data.trim() || e.closest("svg, script, noscript, .hidden-words")) continue; const f = parseFloat(getComputedStyle(e).fontSize); if (f < 18) out.push(`small words ${f}px ${walk.currentNode.data.trim().slice(0, 30)}`); }
        if (document.documentElement.scrollHeight > Math.max(innerHeight, document.body.offsetHeight) + 1) out.push("empty strip below the page");
        document.querySelectorAll(".tabs span, .button, .regions button, .species button span, select, dd, dt, h1, h2, h3, h4").forEach((e) => { if (e.clientWidth && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline") out.push(`cut off ${e.textContent.trim().slice(0, 30)}`); });
        if (document.documentElement.scrollWidth > innerWidth) out.push(`page is ${document.documentElement.scrollWidth}px wide`);
        return [...new Set(out)];
      });
      await p.done(); yes(!bad.length, `${r} ${size}: ${bad.slice(0, 6).join("; ")}`);
    }));
  },
  async "words stand out from what is behind them (WCAG AA)"() {
    const notes = [];
    for (const size of [TALL, WIDE]) await Promise.all(["#/week", "#/map", "#/global", "#/whales", "#/whales/gray", "#/whales/orca", "#/whales/beluga", "#/tracking", "#/tracking form", "#/about"].map(async (r) => {
      const p = await ready(r, size); await p.waitForSelector("main h1"); await sleep(1400);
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
    for (const [size, tag] of [[TALL, "tall"], [WIDE, "wide"]]) await Promise.all([["week", "#/week"], ["map", "#/map"], ["global", "#/global"], ["tracking", "#/tracking"], ["whales", "#/whales"], ["about", "#/about"], ...everyone.map((id) => [id, `#/whales/${id}`])].map(async ([name, r]) => {
      const p = await (name === "tracking" ? ready(r, size) : open(`?date=2027-08-15${r}`, { size })); await p.waitForSelector("main h1"); await sleep(1500);
      await p.shot(`${name}-${tag}`);
      if (name !== "map") { await p.addStyleTag({ content: ".tabs{display:none!important}#bubbles{display:none}" }); await p.evaluate(() => document.querySelectorAll("img").forEach((i) => { i.loading = "eager"; })); await sleep(700); await p.shot(`${name}-${tag}-full`, { fullPage: true }); }
      await p.done();
    }));
  },
};

Object.assign(tests, phoneTests({ open, serve, until, is, yes, h1, stored, sleep, file, forecast, look, settle, globe, whales, seasons, week, monthly, sky, spots, MONTHS, FILES, HOME, TALL, WIDE }));

const wanted = process.argv.slice(2).filter((a) => !a.startsWith("--"));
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
