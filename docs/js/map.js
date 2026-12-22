// The living map.
import { MONTHS, SHORT, count, esc, link, loadAll, monthOf, sightingDate, today } from "./data.js";
import { between, fit, project, toScreen } from "./projection.js";
import { glintTile, makeArt, sizeCanvas } from "./mapart.js";
import { dotAt, drawDots, group } from "./dots.js";
import { shapeSVG } from "./shapes.js";
import { PAUSE, PLAY } from "./playbar.js";
import { phone } from "./device.js";
import { filterPanel } from "./filterpanel.js";

const VIEWS = {
  coast: { label: "Whole Coast", box: [-122, 34.5, -120.45, 36] },
  morro: { label: "Morro Bay", box: [-121.13, 35.215, -120.83, 35.505] },
  avila: { label: "Avila & Pismo", box: [-120.93, 35.0, -120.62, 35.285] },
};
const STEP = 1500;       // time on each month while playing
const FADE = 700;
const ZOOM = 1300;
const LETTERS = phone ? 17 : 20;      // size of the town names

export async function render(page, { query }) {
  const [book, coast, sky] = await loadAll("whales", "coast", "sightings");
  const { whales, order } = book;
  const all = sky.sightings;
  let repaint = () => {};
  const art = await makeArt(coast, { onSharper: () => repaint() });
  // The ocean name is drawn, so its lettering has to be asked for.
  if (phone) document.fonts?.load('italic 38px "Caslon Text"').catch(() => {});
  await Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 1200))]);
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  const asked = query.get("species");
  const state = {
    month: today().month, whole: query.has("all"), species: whales[asked] ? asked : null,
    place: "coast", playing: false,
  };

  page.dataset.title = "Coast Map";
  page.innerHTML = `
    <section class="living" aria-label="Map of whale sightings along the San Luis Obispo coast">
      <canvas class="water"></canvas>
      <div class="glint" aria-hidden="true"><i></i><i></i></div>
      <canvas class="shoreglow"></canvas>
      <canvas class="land"></canvas>
      <canvas class="dots" role="img" aria-label="Whale sightings. Use the See list button to read them."></canvas>
      <div class="views" role="group" aria-label="Choose a view">
        ${Object.entries(VIEWS).map(([id, v]) => `<button type="button" data-place="${id}">${esc(v.label)}</button>`).join("")}
      </div>
      <div class="filters" role="group" aria-label="Choose a whale">
        <button type="button" data-species=""><span></span><span>All whales</span><b></b></button>
        ${order.map((id) => `<button type="button" data-species="${id}">${shapeSVG(whales[id], 22)}<span>${esc(whales[id].name.replace(" whale", ""))}</span><b></b></button>`).join("")}
      </div>
      <div class="calm" hidden role="status"></div>
      <div class="months">
        <button type="button" class="play"></button>
        <div class="when"><h1>${MONTHS[state.month]}</h1><p><button type="button" class="aslist">Sightings</button></p></div>
        <button type="button" class="allyear">All year</button>
        <div class="slider">
          <input type="range" min="0" max="11" step="1" aria-label="Month">
          <div class="stops">${SHORT.map((m, i) => `<button type="button" data-month="${i}" aria-label="${MONTHS[i]}">${m}</button>`).join("")}</div>
        </div>
        <p class="map-note">Sightings from all years are combined. Dots show where people reported whales, not everywhere whales were.</p>
      </div>
      <aside class="sheet" aria-label="Sightings" inert>
        <header><h2></h2><button type="button" class="close" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg></button></header>
        <ul></ul>
      </aside>
    </section>`;

  const $ = (q) => page.querySelector(q);
  const box = $(".living");
  const panel = phone && filterPanel(box, [["View", $(".views")], ["Species", $(".filters")], ["", $(".map-note")]]);
  const canvases = { water: $(".water"), glow: $(".shoreglow"), land: $(".land"), dots: $(".dots") };
  const slider = $(".slider input");
  const sheet = $(".sheet");
  const tile = `url(${glintTile()})`;
  page.querySelectorAll(".glint i").forEach((i) => { i.style.backgroundImage = tile; });

  let w = 0;
  let h = 0;
  let view = null;         // what is on screen now
  let goal = null;         // where the zoom is heading
  let zoom = null;
  let layers = [];         // groups of dots fading in or out
  let chosen = null;
  let names = {};          // where town names sit in the current arrangement
  let namesFrom = {};
  let labels = [];
  let clearTo = 0;         // bottom of the part of the map no panel covers
  let frame = 0;
  let nextStep = 0;
  let lastDraw = 0;

  // ---- where the map fits between the controls
  function viewFor(place) {
    const at = (el) => {
      const a = el.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      return { left: a.left - b.left, top: a.top - b.top, bottom: a.bottom - b.top };
    };
    const floor = at($(".months")).top - 14;
    if (phone) {
      const side = w > h;
      const top = side ? 14 : at($(".map-bar")).bottom + 6;
      clearTo = floor;
      // The whole coast leaves room on the right for the town names.
      const seen = fit(place === "coast" ? [-122, 34.5, side ? -120.45 : -120, 36] : VIEWS[place].box, { x: 12, y: top, w: w - (side ? 170 : 24), h: floor - top }, 0.5);
      const edge = toScreen(seen, project(coast.frame[2], 35))[0] - 4;      // the painted land ends here
      return edge < w ? { ...seen, x: seen.x - (w - edge) / seen.scale } : seen;
    }
    const filters = at($(".filters"));
    const wide = w > h * 1.2;
    const ceiling = wide ? 18 : at($(".views")).bottom + 12;
    const room = { x: 14, y: ceiling, w: (wide || place !== "coast" ? filters.left : w) - 28, h: floor - ceiling };
    clearTo = floor;
    if (wide) room.w -= 150;                      // room for town names beside the coast
    return fit(VIEWS[place].box, room, place === "coast" ? (wide ? 1 : 0) : 0.5);
  }

  function paintBase() {
    art.water(sizeCanvas(canvases.water, w, h), view, w, h);
    art.glow(sizeCanvas(canvases.glow, w, h), view, w, h);
    const ctx = sizeCanvas(canvases.land, w, h);
    art.land(ctx, view, w, h);
    const far = viewFor("coast").scale;
    art.oceanName(ctx, w > h * 1.2 ? w * 0.17 : w * 0.17, h * (w > h * 1.2 ? 0.52 : 0.6), w > h * 1.2 ? 46 : 38, 0.5 * Math.max(0, 1.6 - view.scale / far) / 0.6);
    art.names(ctx, view, names, LETTERS);
  }
  repaint = () => { if (view) paintBase(); };

  /** Choose name positions that stay clear of the dots in every month. */
  function arrange() {
    const sets = [all, ...SHORT.map((_, m) => all.filter((s) => monthOf(s) === m))].map((s) => group(s, goal));
    // A name with no room, or hidden behind the month panel, is left out of a close-up.
    const spots = art.placeNames(goal, w, h, sets, LETTERS);
    if (phone) spots.forEach((t) => {                 // a narrow screen: slide a long name back in from the edge
      const over = Math.min(t.box[2] - (w - 8), t.lx - t.x - 14);
      if (over > 0) { t.lx -= over; t.dx -= over; t.box[0] -= over; t.box[2] -= over; }
    });
    const o = box.getBoundingClientRect();
    const covers = phone ? [...box.querySelectorAll(".map-bar .showing, .map-bar .open-options")].map((e) => e.getBoundingClientRect()) : [];
    const covered = (t) => covers.some((c) => t.box[0] < c.right - o.left && t.box[2] > c.left - o.left && t.box[1] < c.bottom - o.top && t.box[3] > c.top - o.top);
    labels = spots.filter((t) => t.box[2] < w - 4 && t.box[3] < clearTo && !covered(t));
    return Object.fromEntries(labels.map((t) => [t.name, { dx: t.dx, dy: t.dy, alpha: 1 }]));
  }
  function glideNames(t) {
    const to = zoom.names;
    names = {};
    coast.towns.forEach(({ name }) => {
      const a = namesFrom[name] || { ...to[name], alpha: 0 };
      const b = to[name] || { ...namesFrom[name], alpha: 0 };
      if (a.dx === undefined || b.dx === undefined) return;
      names[name] = { dx: a.dx + (b.dx - a.dx) * t, dy: a.dy + (b.dy - a.dy) * t, alpha: a.alpha + (b.alpha - a.alpha) * t };
    });
  }

  const matching = () => all.filter((s) => (!state.species || s.species === state.species)
    && (state.whole || monthOf(s) === state.month));

  /** Fade the old dots out and the new ones in. */
  function changeDots(length = FADE) {
    const now = performance.now();
    const time = still.matches ? 0 : length;
    layers.forEach((l) => { l.from = strength(l, now); l.to = 0; l.start = now; l.time = time; });
    const dots = group(matching(), goal || view).sort((a, b) => b.n - a.n);
    layers.push({ dots, from: 0, to: 1, start: now, time });
    chosen = null;
    wake();
  }
  const strength = (l, now) => {
    const t = l.time ? Math.min(1, Math.max(0, (now - l.start) / l.time)) : 1;
    return l.from + (l.to - l.from) * t * t * (3 - 2 * t);
  };

  function tick(now) {
    frame = 0;
    if (state.playing && now >= nextStep) {
      nextStep = now - nextStep > STEP ? now + STEP : nextStep + STEP;      // keep an even beat
      state.month = (state.month + 1) % 12;
      refresh();
    }
    if (zoom) {
      const t = Math.min(1, (now - zoom.start) / ZOOM);
      const ease = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      view = between(zoom.from, goal, ease, w, h);
      glideNames(ease);
      if (t >= 1) { view = goal; zoom = null; }
      paintBase();
    }
    const busy = zoom || layers.length > 1 || layers.some((l) => strength(l, now) !== l.to);
    if (busy || now - lastDraw > 40 || still.matches) {
      lastDraw = now;
      const ctx = sizeCanvas(canvases.dots, w, h);
      ctx.clearRect(0, 0, w, h);
      layers = layers.filter((l) => l.to || strength(l, now) > 0);
      layers.forEach((l) => drawDots(ctx, l.dots, view, whales, {
        alpha: strength(l, now), time: still.matches ? null : now, chosen,
      }));
    }
    if (busy || state.playing || !still.matches) wake();
  }
  function wake() {
    if (!frame && !document.hidden && page.isConnected) frame = requestAnimationFrame(tick);
  }

  // ---- words and buttons that follow the state
  function words() {
    const here = all.filter((s) => state.whole || monthOf(s) === state.month);
    const shown = state.species ? here.filter((s) => s.species === state.species) : here;
    const month = MONTHS[state.month];
    $(".when h1").textContent = state.whole ? "All year" : month;
    const list = $(".aslist");
    list.innerHTML = shown.length ? `${count(shown.length, "sighting")}<i>See list</i>` : "No sightings";
    list.disabled = !shown.length;
    slider.value = state.month;
    slider.setAttribute("aria-valuetext", month);
    $(".months").classList.toggle("whole", state.whole);
    page.querySelectorAll(".stops button").forEach((b, i) => {
      if (i === state.month && !state.whole) b.setAttribute("aria-current", "true");
      else b.removeAttribute("aria-current");
    });
    $(".allyear").setAttribute("aria-pressed", state.whole);
    const play = $(".play");
    play.innerHTML = state.playing ? PAUSE : PLAY;
    play.setAttribute("aria-label", state.playing ? "Pause" : "Play through the year");
    page.querySelectorAll(".views button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.place === state.place));
    page.querySelectorAll(".filters button").forEach((b) => {
      const id = b.dataset.species;
      const n = id ? here.filter((s) => s.species === id).length : here.length;
      b.querySelector("b").textContent = n.toLocaleString("en-US");
      b.classList.toggle("none", !n);
      b.setAttribute("aria-pressed", (state.species || "") === id);
    });
    if (panel) panel.say(`${state.species ? whales[state.species].name : "All whales"}, ${VIEWS[state.place].label}`);
    const calm = $(".calm");
    const inSight = shown.some((s) => {
      const [x, y] = toScreen(goal, project(s.lon, s.lat));
      return x > 0 && x < w && y > 0 && y < clearTo;
    });
    calm.hidden = inSight;
    if (shown.length && !inSight) {
      calm.innerHTML = `<h2>None in this view</h2><p>${count(shown.length, "sighting")} ${state.whole ? "from all months" : `in ${month}`}, all outside this close-up.</p><button type="button" class="button" data-place="coast">Show the whole coast</button>`;
    } else if (!shown.length) {
      const who = state.species ? whales[state.species].plural : "whales";
      calm.innerHTML = `<h2>No records</h2><p>There are no mapped sightings of ${esc(who)} along this coast in ${month}. Whales may still have passed without being reported.</p>
        ${state.playing ? "" : '<button type="button" class="button">Show all year</button>'}`;
    }
  }
  function refresh(length) {
    words();
    closeSheet();
    changeDots(length);
  }

  function setPlaying(on) {
    state.playing = on;
    if (on) state.whole = false;
    nextStep = performance.now() + STEP;
  }

  // ---- the list of sightings behind a dot
  function openSheet(sightings, title) {
    if (state.playing) { setPlaying(false); words(); }
    if (panel) panel.close();
    const rows = [...sightings].sort((a, b) => b.date.localeCompare(a.date));
    $(".sheet h2").textContent = title || count(rows.length, "sighting");
    $(".sheet ul").innerHTML = rows.map((s) => `<li>${shapeSVG(whales[s.species], 26)}
      <div><strong>${esc(whales[s.species].name)}</strong><span>${sightingDate(s.date)}</span><span>Shared by ${esc(s.source)}</span>
      ${s.approx ? '<span class="approx">Approximate location</span>' : ""}</div>${link(s.url, "Record")}</li>`).join("");
    $(".sheet ul").scrollTop = 0;
    sheet.inert = false;
    sheet.classList.add("open");
    $(".close").focus({ preventScroll: true });
    wake();
  }
  function closeSheet() {
    if (!sheet.classList.contains("open")) return;
    sheet.classList.remove("open");
    sheet.inert = true;
    chosen = null;
    wake();
  }

  // ---- taps
  let press = null;
  canvases.dots.addEventListener("pointerdown", (e) => { press = [e.clientX, e.clientY]; });
  canvases.dots.addEventListener("pointerup", (e) => {
    if (!press || Math.hypot(e.clientX - press[0], e.clientY - press[1]) > 14) return;
    press = null;
    const b = box.getBoundingClientRect();
    const top = layers.findLast?.((l) => l.to) || layers[layers.length - 1];
    const dot = top && dotAt(top.dots, view, e.clientX - b.left, e.clientY - b.top);
    if (!dot) { closeSheet(); return; }
    chosen = dot;
    openSheet(dot.sightings);
  });
  box.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || !box.contains(b)) return;
    if (b.dataset.place) {
      state.place = b.dataset.place;
      goal = viewFor(state.place);
      namesFrom = names;
      if (still.matches) { view = goal; names = arrange(); paintBase(); } else zoom = { from: view, start: performance.now(), names: arrange() };
      refresh(ZOOM);
    } else if (b.dataset.species !== undefined) {
      state.species = b.dataset.species === state.species ? null : b.dataset.species || null;
      refresh();
    } else if (b.dataset.month !== undefined) {
      setPlaying(false); state.whole = false; state.month = +b.dataset.month; refresh();
    } else if (b.matches(".play")) {
      setPlaying(!state.playing); refresh();
    } else if (b.matches(".allyear")) {
      setPlaying(false); state.whole = !state.whole; refresh();
    } else if (b.matches(".calm .button")) {
      state.whole = true; refresh();
    } else if (b.matches(".aslist")) {
      const what = state.species ? whales[state.species].plural : "sightings";
      openSheet(matching(), state.whole ? `All ${what}` : `${what[0].toUpperCase()}${what.slice(1)} in ${MONTHS[state.month]}`);
    } else if (b.matches(".close")) closeSheet();
  });
  slider.addEventListener("input", () => {
    setPlaying(false); state.whole = false; state.month = +slider.value; refresh();
  });
  const keys = (e) => { if (e.key === "Escape") closeSheet(); };
  addEventListener("keydown", keys);
  const waking = () => { nextStep = performance.now() + STEP; wake(); };
  document.addEventListener("visibilitychange", waking);

  const watch = new ResizeObserver(() => {
    const b = box.getBoundingClientRect();
    if (!b.width || (b.width === w && b.height === h)) return;
    const first = !w;
    w = b.width; h = b.height;
    zoom = null;
    view = goal = viewFor(state.place);
    names = arrange();
    paintBase();
    if (first) refresh(); else { layers = []; changeDots(0); }
  });
  page.addEventListener("shown", () => watch.observe(box));

  // Read by the browser tests.
  page.inspect = () => ({ view, state: { ...state }, labels, dots: layers[layers.length - 1]?.dots, size: [w, h], moving: !!zoom });

  return () => {
    cancelAnimationFrame(frame);
    watch.disconnect();
    removeEventListener("keydown", keys);
    document.removeEventListener("visibilitychange", waking);
  };
}
