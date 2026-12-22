// Global: where in the world each species has been recorded, month by month.
import { MONTHS, SHORT, count, esc, link, loadAll, monthWords, today } from "./data.js";
import { REGIONS, between, fitView, hold, loadWorld, onScreen, place, shows } from "./worldmap.js";
import { cellAt, drawCells, layOut, legendGradient } from "./cells.js";
import { sizeCanvas } from "./mapart.js";
import { shapeSVG } from "./shapes.js";
import { PAUSE, PLAY } from "./playbar.js";
import { phone } from "./device.js";
import { filterPanel } from "./filterpanel.js";

const STEP = 1500;
const FADE = 600;
const ZOOM = 1300;
const CLOSE = 2;            // how far a destination is zoomed in beyond its region

export async function render(page, { query }) {
  const [book, grid, spots] = await loadAll("whales", "global", "destinations");
  const world = await loadWorld();
  const { whales } = book;
  const everyone = [...book.order, ...book.world];
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const asked = query.get("species");
  const state = { species: whales[asked] ? asked : "humpback", month: today().month, whole: query.has("all"), region: "world", playing: false, everywhere: false };

  page.dataset.title = "Global";
  page.innerHTML = `
    <div class="page-title"><h1>Around the world</h1><p>Where 14 species of whale have been recorded, month by month</p></div>
    <div class="globe-layout">
      <div class="globe-side">
        <button type="button" class="pick" aria-expanded="false" aria-controls="species"><span class="pick-name"></span><span class="pick-hint">Change species</span></button>
        <div class="regions" role="group" aria-label="Choose a region">${Object.entries(REGIONS).map(([id, name]) => `<button type="button" data-region="${id}">${esc(name)}</button>`).join("")}</div>
      </div>
      <div class="species" id="species" hidden>${[["Central California coast", book.order], ["Elsewhere in the world", book.world]].map(([name, ids]) => `<h2>${name}</h2><div>${ids.map((id) => `<button type="button" data-species="${id}">${shapeSVG(whales[id], 22)}<span>${esc(whales[id].name)}</span></button>`).join("")}</div>`).join("")}</div>
      <section class="globe" aria-label="World map of whale records">
        <canvas class="base"></canvas>
        <canvas class="cells" role="img"></canvas>
        <canvas class="before" aria-hidden="true"></canvas>
        <div class="told" role="status" hidden></div>
      </section>
      <div class="legend"><span>Fewer records</span><i style="background:${legendGradient}"></i><span>More</span></div>
      <div class="months flow">
        <button type="button" class="play"></button>
        <div class="when"><h2></h2><p></p></div>
        <button type="button" class="allyear">All year</button>
        <div class="slider"><input type="range" min="0" max="11" step="1" aria-label="Month">
          <div class="stops">${SHORT.map((m, i) => `<button type="button" data-month="${i}" aria-label="${MONTHS[i]}">${m}</button>`).join("")}</div></div>
      </div>
      <p class="globe-note">Shows where whales were recorded. Areas with more surveys and tours have more records, and some records are repeat photos of the same whale.</p>
    </div>
    <section class="block panel places-list"><h2>Where and when to see them</h2><p class="lead filter-words"></p><div class="buttons filter-buttons"></div><ul class="spots"></ul></section>`;

  const $ = (q) => page.querySelector(q);
  const box = $(".globe");
  const slider = $(".slider input");
  const panel = phone && filterPanel($(".globe-layout"), [["Region", $(".regions")], ["", $(".species")]]);
  if (panel) $(".species").hidden = false;
  let w = 0;
  let h = 0;
  let view = null;
  let cam = null;
  let zoom = null;
  let layers = [];
  let chosen = null;         // a cell or a destination
  let pins = [];
  let frame = 0;
  let nextStep = 0;
  let turn = 0;
  let going = false;
  let dirty = false;          // the map has been dragged and needs painting again
  let gone = false;

  const kind = () => grid.species[state.species];
  const counts = () => (state.whole ? kind().year : kind().months[state.month]);
  /** All twelve months share one scale, so they can be compared. */
  const most = () => Math.max(1, ...(state.whole ? kind().year : kind().months.flat()));
  const matches = (d) => d.species.some((s) => s.id === state.species && (state.whole || s.months.includes(state.month + 1)));

  function drawPins(ctx) {
    pins.forEach((d) => {
      const at = place(view, d.lon, d.lat);
      if (!at) return;
      const [x, y] = onScreen(cam, at);
      if (x < -20 || y < -20 || x > w + 20 || y > h + 20) return;
      const on = chosen?.spot === d;
      ctx.beginPath(); ctx.arc(x, y, on ? 10 : 6.5, 0, Math.PI * 2);
      ctx.fillStyle = on ? "#ffffff" : "#8fe3e4"; ctx.fill();
      ctx.strokeStyle = "#04203a"; ctx.lineWidth = 3; ctx.stroke();
      if (on) { ctx.beginPath(); ctx.arc(x, y, 17, 0, Math.PI * 2); ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2.5; ctx.stroke(); }
    });
  }
  const strength = (l, now) => { const t = l.time ? Math.min(1, (now - l.start) / l.time) : 1; return l.from + (l.to - l.from) * t; };

  function tick(now) {
    frame = 0;
    if (!view) return;
    if (state.playing && now >= nextStep) {
      nextStep = now - nextStep > STEP ? now + STEP : nextStep + STEP;
      state.month = (state.month + 1) % 12;
      refresh();
    }
    if (zoom) {
      const t = Math.min(1, (now - zoom.start) / ZOOM);
      const ease = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      cam = t >= 1 ? zoom.to : between(zoom.from, zoom.to, ease, w, h);
      if (t >= 1) zoom = null;
      world.paint($(".base"), view, cam, w, h);
    }
    if (dirty) { dirty = false; world.paint($(".base"), view, cam, w, h); }
    layers = layers.filter((l) => l.to || strength(l, now) > 0);
    const ctx = sizeCanvas($(".cells"), w, h);
    ctx.clearRect(0, 0, w, h);
    layers.forEach((l) => drawCells(ctx, l.laid, cam, w, h, strength(l, now), l.to ? chosen?.cell : null));
    world.shore(ctx, view, cam);
    drawPins(ctx);
    if (zoom || state.playing || layers.some((l) => strength(l, now) !== l.to)) wake();
  }
  function wake() { if (!frame && !gone && !document.hidden) frame = requestAnimationFrame(tick); }

  function changeCells() {
    if (!view) return;
    const now = performance.now();
    const time = still.matches ? 0 : FADE;
    layers.forEach((l) => { l.from = strength(l, now); l.to = 0; l.start = now; l.time = time; });
    layers.push({ laid: layOut(view, grid, kind().cells, counts(), most()), from: 0, to: 1, start: now, time });
    wake();
  }

  /** On an upright phone the map fills the height of its frame, and is dragged sideways to see the rest. */
  function fitPhone(next) {
    const high = ((next.rect[3] - next.rect[1]) / (next.rect[2] - next.rect[0])) * 10000;
    const scale = w > h * 1.2 ? Math.min(w / 10000, h / high) : Math.max(w / 10000, h / high);
    return hold({ scale, x: 5000 - w / 2 / scale, y: high / 2 - h / 2 / scale }, next, w, h);
  }

  /** Move to a region, fading between maps, then close in on a destination if there is one. */
  async function go(region, spot = null) {
    const mine = ++turn;
    going = true;
    const next = await world.prepare(region);
    if (mine !== turn || gone || !w) return;
    const whole = phone ? fitPhone(next) : fitView(next, w, h);
    let goal = whole;
    if (spot) {
      const [x, y] = place(next, spot.lon, spot.lat);
      const scale = (phone ? Math.max(w, 600) / 10000 : whole.scale) * (region === "world" ? CLOSE * 1.8 : CLOSE);
      goal = hold({ scale, x: x - (w * (phone && w < h * 1.2 ? 0.5 : 0.7)) / scale,      // leaves room for the words on the left
        y: y - (h * (phone && w < h * 1.2 ? 0.28 : 0.5)) / scale }, next, w, h);
    }
    const moved = view?.id !== next.id;
    if (moved && view && !still.matches) {
      const old = $(".before");
      const ctx = sizeCanvas(old, w, h);
      ctx.drawImage($(".base"), 0, 0, w, h);
      ctx.drawImage($(".cells"), 0, 0, w, h);
      old.classList.remove("fading"); void old.offsetWidth; old.classList.add("fading");
    }
    const from = moved || !cam ? whole : cam;
    view = next;
    state.region = region;
    if (moved) layers = [];
    const same = Math.abs(from.scale - goal.scale) < 1e-6 && Math.hypot(from.x - goal.x, from.y - goal.y) < 1;
    if (chosen?.spot) clear(place(next, chosen.spot.lon, chosen.spot.lat), goal);
    if (still.matches || same) { zoom = null; cam = goal; } else { cam = from; zoom = { from, to: goal, start: performance.now() }; }
    world.paint($(".base"), view, cam, w, h);
    going = false;
    if (moved) changeCells();
    words();
    wake();
  }

  function words() {
    const month = MONTHS[state.month];
    const whale = whales[state.species];
    if (panel) panel.say(`${whale.name}, ${REGIONS[state.region]}`);
    const total = counts().reduce((a, b) => a + b, 0);
    $(".pick-name").innerHTML = `${shapeSVG(whale, 26)}${esc(whale.name)}`;
    $(".when h2").textContent = state.whole ? "All year" : month;
    $(".when p").textContent = count(total, "record");
    $(".cells").setAttribute("aria-label", `${whale.name}, ${state.whole ? "all year" : month}: ${count(total, "record")} worldwide.`);
    slider.value = state.month;
    slider.setAttribute("aria-valuetext", month);
    $(".months").classList.toggle("whole", state.whole);
    page.querySelectorAll(".stops button").forEach((b, i) => {
      if (i === state.month && !state.whole) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
    });
    $(".allyear").setAttribute("aria-pressed", state.whole);
    $(".play").innerHTML = state.playing ? PAUSE : PLAY;
    $(".play").setAttribute("aria-label", state.playing ? "Pause" : "Play through the year");
    page.querySelectorAll(".regions button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.region === state.region));
    page.querySelectorAll(".species button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.species === state.species));
  }

  function list() {
    const whale = whales[state.species];
    const here = spots.places.filter(matches);
    pins = state.everywhere ? spots.places : here;
    const time = state.whole ? "in any month" : `in ${MONTHS[state.month]}`;
    $(".filter-words").textContent = state.everywhere ? `All ${spots.places.length} destinations, with the months their sources give.`
      : here.length ? `${count(here.length, "destination")} for ${whale.plural} ${time}.` : `None of these destinations is known for ${whale.plural} ${time}.`;
    $(".filter-buttons").innerHTML = state.everywhere
      ? `<button type="button" class="button second" data-list="match">Only ${esc(whale.plural)} ${time}</button>`
      : `${state.whole ? "" : `<button type="button" class="button second" data-list="year">${esc(whale.name)}, all months</button>`}<button type="button" class="button second" data-list="all">All destinations</button>`;
    $(".places-list .spots").innerHTML = pins.map((d) => `<li class="spot" data-spot="${d.id}"><div><h3>${esc(d.name)}</h3><p class="town">${esc(d.country)}</p></div>
      <ul class="best">${d.species.map((s) => `<li${s.id === state.species ? ' class="this"' : ""}>${shapeSVG(whales[s.id], 20)}<span>${esc(whales[s.id].name)}: ${monthWords(s.months)}</span></li>`).join("")}</ul>
      <p>${esc(d.note)}</p>
      <p class="from">Source: ${d.sources.map((s) => link(s.url, s.title)).join("; ")}</p>
      <button type="button" class="button second" aria-label="Show ${esc(d.name)} on the map">Show on map</button></li>`).join("");
  }

  /** Keep the words clear of the place they describe. */
  function clear(point, from) {
    if (!point) return;                                   // this map cannot show it; the next one will
    const told = $(".told");
    const [x, y] = onScreen(from, point);
    const [wide, high] = [told.offsetWidth, told.offsetHeight];
    const covers = (left, top) => x > left - 14 && x < left + wide + 14 && y > top - 14 && y < top + high + 14;
    const corner = !covers(14, h - high - 14) ? "" : !covers(14, 14) ? "up" : "up right";
    told.className = `told ${corner}`;
  }
  function tell(html) {
    const told = $(".told");
    told.hidden = !html;
    told.innerHTML = html ? `<div>${html}</div><button type="button" class="close" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg></button>` : "";
  }
  function forget() { chosen = null; tell(""); }

  function refresh() {
    if (chosen?.cell !== undefined) forget();
    if (chosen?.spot && !state.everywhere && !matches(chosen.spot)) forget();
    words();
    list();
    changeCells();
  }
  function setPlaying(on) { state.playing = on; if (on) state.whole = false; nextStep = performance.now() + STEP; }

  function pickSpot(d, move) {
    if (state.playing) { setPlaying(false); words(); }
    chosen = { spot: d };
    tell(`<strong>${esc(d.name)}</strong><span>${esc(d.country)}</span>${d.species.map((s) => `<span>${esc(whales[s.id].name)}: ${monthWords(s.months)}</span>`).join("")}`);
    if (view) clear(place(view, d.lon, d.lat), cam);
    if (move) {
      // The polar view turns other continents on their side, so it is only used near Antarctica.
      const region = d.lat < -55 ? "southern-ocean" : ["north-pacific", "north-atlantic", "australia-nz"].find((r) => shows(world.views[r], d.lon, d.lat)) || "world";
      go(region, d);
      box.scrollIntoView({ block: "center", behavior: still.matches ? "auto" : "smooth" });
    }
    wake();
  }

  // ---- taps
  let press = null;
  const top = $(".cells");
  top.addEventListener("pointerdown", (e) => { press = [e.clientX, e.clientY]; });
  if (phone) {
    let drag = null;
    top.addEventListener("pointerdown", (e) => { drag = cam && !zoom && e.isPrimary ? { x: e.clientX, from: cam } : null; });
    top.addEventListener("pointermove", (e) => {
      if (!drag || !view || zoom || Math.abs(e.clientX - drag.x) < 6) return;
      cam = hold({ ...drag.from, x: drag.from.x - (e.clientX - drag.x) / cam.scale }, view, w, h);
      dirty = true;
      wake();
    });
    ["pointerup", "pointercancel"].forEach((t) => top.addEventListener(t, () => { drag = null; }));
  }
  top.addEventListener("pointerup", (e) => {
    if (!press || Math.hypot(e.clientX - press[0], e.clientY - press[1]) > 14 || !view) return;
    press = null;
    const b = box.getBoundingClientRect();
    const x = e.clientX - b.left;
    const y = e.clientY - b.top;
    const pin = pins.map((d) => { const at = place(view, d.lon, d.lat); const p = at && onScreen(cam, at); return { d, gap: p ? Math.hypot(p[0] - x, p[1] - y) : 999 }; }).sort((p, q) => p.gap - q.gap)[0];
    const laid = layers.find((l) => l.to)?.laid || [];
    const cell = cellAt(laid, cam, x, y);
    if (pin && pin.gap < 24 && !(cell && Math.hypot(onScreen(cam, cell.center)[0] - x, onScreen(cam, cell.center)[1] - y) < pin.gap - 6)) { pickSpot(pin.d, false); return; }
    if (!cell) { forget(); wake(); return; }
    if (state.playing) { setPlaying(false); words(); }
    chosen = { cell: cell.id };
    tell(`<strong>${esc(grid.areas[grid.names[cell.id]])}</strong><span>${esc(whales[state.species].name)}, ${state.whole ? "all year" : MONTHS[state.month]}</span><span>${count(cell.n, "record")}</span>`);
    clear(cell.center, cam);
    wake();
  });

  const species = $(".species");
  const showSpecies = (on) => { if (panel) return; species.hidden = !on; $(".pick").setAttribute("aria-expanded", on); };
  page.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) {
      const card = !e.target.closest("a") && e.target.closest(".spot");
      if (card) pickSpot(spots.places.find((d) => d.id === card.dataset.spot), true);
      return;
    }
    if (b.matches(".pick")) showSpecies(species.hidden);
    else if (b.dataset.species) { state.species = b.dataset.species; state.everywhere = false; showSpecies(false); if (!panel) $(".pick").focus({ preventScroll: true }); forget(); refresh(); }
    else if (b.dataset.region) { forget(); go(b.dataset.region); }
    else if (b.dataset.month !== undefined) { setPlaying(false); state.whole = false; state.month = +b.dataset.month; refresh(); }
    else if (b.matches(".play")) { setPlaying(!state.playing); refresh(); }
    else if (b.matches(".allyear")) { setPlaying(false); state.whole = !state.whole; refresh(); }
    else if (b.matches(".close")) { forget(); wake(); }
    else if (b.dataset.list) { state.everywhere = b.dataset.list === "all"; if (b.dataset.list === "year") { setPlaying(false); state.whole = true; } refresh(); }
    else if (b.closest(".spot")) pickSpot(spots.places.find((d) => d.id === b.closest(".spot").dataset.spot), true);
  });
  slider.addEventListener("input", () => { setPlaying(false); state.whole = false; state.month = +slider.value; refresh(); });
  const keys = (e) => { if (e.key === "Escape") { showSpecies(false); forget(); wake(); } };
  addEventListener("keydown", keys);
  const waking = () => { nextStep = performance.now() + STEP; wake(); };
  document.addEventListener("visibilitychange", waking);

  words();
  list();
  const watch = new ResizeObserver(() => {
    const b = box.getBoundingClientRect();
    if (!b.width || (b.width === w && b.height === h)) return;
    w = b.width; h = b.height;
    cam = null; view = null; layers = [];
    go(state.region, chosen?.spot && state.region !== "world" ? chosen.spot : null);
  });
  page.addEventListener("shown", () => {
    watch.observe(box);
    document.fonts?.ready.then(() => { if (view && !zoom && !gone) world.paint($(".base"), view, cam, w, h); });
  });
  // Read by the browser tests.
  page.inspect = () => ({ state: { ...state }, view: view?.id, cam, moving: going || !!zoom, chosen, size: [w, h],
    cells: (layers.find((l) => l.to)?.laid || []).map((c) => ({ id: c.id, n: c.n, at: onScreen(cam, c.center) })),
    pins: pins.map((d) => ({ id: d.id, at: view && place(view, d.lon, d.lat) && onScreen(cam, place(view, d.lon, d.lat)) })) });

  return () => {
    gone = true;
    cancelAnimationFrame(frame);
    watch.disconnect();
    removeEventListener("keydown", keys);
    document.removeEventListener("visibilitychange", waking);
  };
}
