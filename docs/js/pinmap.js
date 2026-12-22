// The map on Personal Tracking: saved sightings, or a place being chosen, on the coast or the world.
import { esc, load } from "./data.js";
import { phone } from "./device.js";
import { project, fit, toScreen, LAT0, LON0 } from "./projection.js";
import { makeArt, sizeCanvas } from "./mapart.js";
import { dotAt, drawDots, group } from "./dots.js";
import { fitView, hold, loadWorld, onScreen, place, whereIs } from "./worldmap.js";

const SQUEEZE = Math.cos((LAT0 * Math.PI) / 180);
export const onCoast = ({ lat, lon }) => lat > 34.6 && lat < 35.95 && lon > -121.9 && lon < -120.45;

/** onPick is given when the map is for choosing a place; onTap when it shows saved sightings. */
export function pinMap(frame, whales, { onTap, onPick } = {}) {
  frame.classList.add("pinmap");
  frame.innerHTML = `<canvas role="img" aria-label="${onPick ? "Map for choosing a place" : "Map of your sightings"}"></canvas>
    <div class="views" role="group" aria-label="Choose a map"><button type="button" data-map="coast">Central Coast</button><button type="button" data-map="world">World</button></div>
    <button type="button" class="button second out" hidden>Zoom out</button>`;
  const canvas = frame.querySelector("canvas");
  let which = "coast";
  let entries = [];
  let mark = null;
  let dots = [];
  let labels = [];
  let cam = null;
  let chosen = null;
  let near = false;            // zoomed in on part of the world, for choosing a place
  let art = null;
  let world = null;
  let globe = null;
  let gone = false;
  let turn = 0;
  let w = 0;
  let h = 0;

  async function draw(keep = false) {
    const mine = ++turn;
    ({ width: w, height: h } = frame.getBoundingClientRect());
    if (!w) return;
    if (which === "coast") art ||= await makeArt(await load("coast"));
    else { world ||= await loadWorld(); globe ||= await world.prepare("world"); }
    if (gone || mine !== turn) return;
    const base = document.createElement("canvas");
    const ctx = sizeCanvas(canvas, w, h);
    if (which === "coast") {
      cam = fit([-122, 34.5, phone ? -119.75 : -120.4, 36], { x: 12, y: 14, w: w - 24, h: h - 28 }, 0.5);
      if (phone) {                                     // the longest town name has to fit beside its dot
        const over = Math.max(...art.placeNames(cam, w, h, [], 18).map((t) => t.box[2])) - (w - 6);
        if (over > 0) cam.x += over / cam.scale;
      }
      art.water(ctx, cam, w, h);
      const top = sizeCanvas(base, w, h);
      art.glow(top, cam, w, h);
      ctx.drawImage(base, 0, 0, w, h);
      art.land(top, cam, w, h);
      dots = group(entries, cam);
      const spots = art.placeNames(cam, w, h, [dots], 18);
      if (phone) spots.forEach((t) => { const over = Math.min(t.box[2] - (w - 8), t.dx - 14); if (over > 0) { t.dx -= over; t.box[0] -= over; t.box[2] -= over; } });
      labels = spots;
      art.names(top, cam, Object.fromEntries(spots.map((t) => [t.name, t])), 18);
      ctx.drawImage(base, 0, 0, w, h);
    } else {
      if (!keep || !cam) cam = fitView(globe, w, h);
      world.paint(base, globe, cam, w, h);
      ctx.drawImage(base, 0, 0, w, h);
      dots = group(entries, cam, (lon, lat) => place(globe, lon, lat));
    }
    drawDots(ctx, dots.sort((a, b) => b.n - a.n), cam, whales, { chosen });
    if (mark) {
      const at = which === "coast" ? toScreen(cam, project(mark.lon, mark.lat)) : onScreen(cam, place(globe, mark.lon, mark.lat));
      ctx.beginPath(); ctx.arc(at[0], at[1], 11, 0, Math.PI * 2);
      ctx.fillStyle = "#ffe3a6"; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = "#04203a"; ctx.stroke();
      ctx.beginPath(); ctx.arc(at[0], at[1], 20, 0, Math.PI * 2); ctx.lineWidth = 3; ctx.strokeStyle = "#ffe3a6"; ctx.stroke();
    }
    frame.querySelectorAll(".views button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.map === which));
    frame.querySelector(".out").hidden = !near;
  }
  const safely = (keep) => draw(keep).catch((err) => {
    console.warn("Map could not load:", err);
    if (gone || frame.querySelector(".map-missing")) return;
    frame.insertAdjacentHTML("beforeend", `<p class="map-missing">${esc("The map could not load. Your saved sightings are not affected.")}</p>`);
  });

  let press = null;
  canvas.addEventListener("pointerdown", (e) => { press = [e.clientX, e.clientY]; });
  canvas.addEventListener("pointerup", (e) => {
    if (!press || !cam || Math.hypot(e.clientX - press[0], e.clientY - press[1]) > 14) return;
    press = null;
    const b = frame.getBoundingClientRect();
    const x = e.clientX - b.left;
    const y = e.clientY - b.top;
    if (!onPick) {
      chosen = dotAt(dots, cam, x, y);
      onTap?.(chosen?.sightings || []);
      const keep = chosen;
      safely(true).then(() => { if (keep) chosen = dots.find((d) => d.sightings[0].id === keep.sightings[0].id) || null; });
      return;
    }
    const mx = cam.x + x / cam.scale;
    const my = cam.y + y / cam.scale;
    if (which === "coast") mark = { lat: LAT0 - my, lon: LON0 + mx / SQUEEZE };
    else {
      const at = whereIs(globe, mx, my);
      if (!at) return;
      if (!near) {                                     // the first tap comes closer, the second one places the mark
        const scale = cam.scale * 7;
        cam = hold({ scale, x: mx - w / 2 / scale, y: my - h / 2 / scale }, globe, w, h);
        near = true;
        onPick(null, "near");
        safely(true);
        return;
      }
      mark = at;
    }
    mark = { lat: +mark.lat.toFixed(4), lon: +mark.lon.toFixed(4) };
    onPick(mark);
    safely(true);
  });
  frame.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b?.dataset.map) { which = b.dataset.map; near = false; chosen = null; onTap?.([]); onPick?.(null, which); safely(); }
    else if (b?.matches(".out")) { near = false; onPick?.(null, "world"); safely(); }
  });
  const watch = new ResizeObserver(() => { const b = frame.getBoundingClientRect(); if (b.width !== w || b.height !== h) { near = false; safely(); } });
  watch.observe(frame);

  return {
    show(list, { choose = false } = {}) {
      entries = list.map((s) => ({ ...s, lat: s.place.lat, lon: s.place.lon }));
      chosen = null;
      if (choose) which = entries.every(onCoast) ? "coast" : "world";
      if (w) safely();
    },
    mark(at) { mark = at; if (at && !onCoast(at)) which = "world"; if (w) safely(); },
    inspect: () => ({ labels, which, near, mark, dots: dots.map((d) => ({ n: d.n, at: cam && toScreen(cam, d.at) })) }),
    stop() { gone = true; watch.disconnect(); },
  };
}
