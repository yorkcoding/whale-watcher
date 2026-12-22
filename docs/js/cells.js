// Glowing cells: how many records each square of sea holds, on a logarithmic scale.
import { fromMiddle, onScreen, place } from "./worldmap.js";

// One hue from dim to bright. Brighter means more records.
const RAMP = [[120, 70, 40], [190, 112, 44], [240, 168, 70], [255, 214, 130], [255, 248, 222]];
const STEPS = 24;
export const colorAt = (t) => {
  const at = Math.min(0.9999, Math.max(0, t)) * (RAMP.length - 1);
  const i = Math.floor(at);
  return RAMP[i].map((v, k) => Math.round(v + (RAMP[i + 1][k] - v) * (at - i)));
};
export const legendGradient = `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map((t) => `rgb(${colorAt(t)})`).join(", ")})`;

const glows = new Map();
function glow(step) {
  if (!glows.has(step)) {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const ctx = c.getContext("2d");
    const [r, g, b] = colorAt(step / STEPS);
    const halo = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    halo.addColorStop(0, `rgba(${r},${g},${b},.5)`);
    halo.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, 64, 64);
    glows.set(step, c);
  }
  return glows.get(step);
}

/** Work out where every cell of a species falls in a view. counts is one number per cell. */
export function layOut(view, grid, cells, counts, most) {
  const { cell: size, columns } = grid;
  const out = [];
  cells.forEach((id, i) => {
    const n = counts[i];
    if (!n) return;
    const north = 90 - Math.floor(id / columns) * size;
    const west = -180 + (id % columns) * size;
    // In the world view, a cell across the outer edge is drawn as two pieces.
    const pieces = [];
    if (view.kind === "equal-earth") {
      const from = fromMiddle(west, view.lon);
      if (from + size > 180) pieces.push([from, 180], [-180, from + size - 360]); else pieces.push([from, from + size]);
    } else pieces.push([west, west + size]);
    pieces.forEach(([a, b]) => {
      const at = (lon, lat) => (view.kind === "equal-earth" ? place(view, 0, lat, lon) : place(view, lon, lat));
      const south = north - size;
      const mid = (a + b) / 2;
      const shape = [at(a, north), at(mid, north), at(b, north), at(b, south), at(mid, south), at(a, south)];
      const center = at(mid, (north + south) / 2);
      if (!center || shape.some((p) => !p)) return;
      out.push({ id, n, t: Math.log(n + 1) / Math.log(most + 1), shape, center });
    });
  });
  return out.sort((a, b) => a.n - b.n);
}

export function drawCells(ctx, laid, cam, w, h, alpha = 1, chosen = null) {
  if (alpha <= 0) return;
  const seen = [];
  for (const c of laid) {
    const [x, y] = onScreen(cam, c.center);
    if (x < -60 || y < -60 || x > w + 60 || y > h + 60) continue;
    const pts = c.shape.map((p) => onScreen(cam, p));
    seen.push({ c, x, y, pts, r: Math.max(5, Math.hypot(pts[0][0] - pts[3][0], pts[0][1] - pts[3][1])) });
  }
  ctx.globalAlpha = alpha;
  for (const { c, x, y, r } of seen) ctx.drawImage(glow(Math.round(c.t * STEPS)), x - r * 1.5, y - r * 1.5, r * 3, r * 3);
  for (const { c, pts } of seen) {
    ctx.beginPath();
    pts.forEach(([x, y], i) => ctx[i ? "lineTo" : "moveTo"](x, y));
    ctx.closePath();
    ctx.globalAlpha = alpha * (0.6 + 0.35 * c.t);
    ctx.fillStyle = `rgb(${colorAt(c.t)})`;
    ctx.fill();
  }
  const mark = seen.find((s) => s.c.id === chosen);
  if (mark) {
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(mark.x, mark.y, Math.max(13, mark.r * 0.85), 0, Math.PI * 2);
    ctx.strokeStyle = "#04203a"; ctx.lineWidth = 6; ctx.stroke();
    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 3; ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** The cell under a finger, or the nearest one within reach of it. */
export function cellAt(laid, cam, x, y) {
  let best = null;
  let bestGap = 26;
  for (const c of laid) {
    const [cx, cy] = onScreen(cam, c.center);
    const gap = Math.hypot(cx - x, cy - y);
    if (gap < bestGap) { best = c; bestGap = gap; }
  }
  if (best) return best;
  return laid.find((c) => {                               // a large cell, when zoomed in
    let inside = false;
    const p = c.shape.map((q) => onScreen(cam, q));
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) inside = !inside;
    }
    return inside;
  }) || null;
}
