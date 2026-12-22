// Groups sightings that would sit on top of each other, and draws them glowing.
import { project, toScreen } from "./projection.js";
import { traceShape } from "./shapes.js";

const SINGLE = 8.5;
const radiusOf = (n) => (n === 1 ? SINGLE : Math.min(30, 11.5 + 2.7 * Math.log2(n)));

/** Sightings at the same or nearly the same screen position become one group.
 *  A group sits on one of its own sightings, never on an average spot that could be ashore. */
export function group(sightings, view, locate = project) {
  let groups = [];
  const settle = (g) => {
    const cx = g.members.reduce((t, m) => t + m.sx, 0) / g.members.length;
    const cy = g.members.reduce((t, m) => t + m.sy, 0) / g.members.length;
    let best = Infinity;
    g.members.forEach((m) => {
      const d = (m.sx - cx) ** 2 + (m.sy - cy) ** 2;
      if (d < best) { best = d; g.sx = m.sx; g.sy = m.sy; g.at = m.at; }
    });
    g.r = radiusOf(g.members.length);
  };
  sightings.forEach((s) => {
    const at = locate(s.lon, s.lat);
    if (!at) return;
    const [sx, sy] = toScreen(view, at);
    const m = { s, at, sx, sy };
    const home = groups.find((g) => (g.sx - sx) ** 2 + (g.sy - sy) ** 2 < 13 * 13);
    if (home) home.members.push(m);
    else groups.push({ members: [m], sx, sy, at });
  });
  groups.forEach(settle);
  for (let changed = true; changed;) {
    changed = false;
    groups.sort((a, b) => b.members.length - a.members.length);
    for (let i = 0; i < groups.length; i++) {
      const a = groups[i];
      if (!a) continue;
      for (let j = i + 1; j < groups.length; j++) {
        const b = groups[j];
        if (b && Math.hypot(a.sx - b.sx, a.sy - b.sy) < (a.r + b.r) * 0.86) {
          a.members.push(...b.members);
          groups[j] = null;
          changed = true;
        }
      }
    }
    groups = groups.filter(Boolean);
    if (changed) groups.forEach(settle);
  }
  return groups.map((g, i) => {
    const tally = {};
    g.members.forEach(({ s }) => { tally[s.species] = (tally[s.species] || 0) + 1; });
    return { at: g.at, r: g.r, n: g.members.length, tally, beat: (i * 2.4) % 6.28, sightings: g.members.map((m) => m.s) };
  });
}

const sprites = new Map();

/** Each kind of dot is painted once and then stamped, which keeps the iPad cool. */
function sprite(dot, whales, dpr) {
  const share = Object.entries(dot.tally).sort((a, b) => b[1] - a[1]);
  const key = `${dpr}|${dot.n}|${share.map((x) => x.join(":")).join(",")}`;
  if (sprites.has(key)) return sprites.get(key);
  const r = dot.r;
  const reach = r * 2.3 + 6;
  const c = document.createElement("canvas");
  c.width = c.height = Math.ceil(reach * 2 * dpr);
  const ctx = c.getContext("2d");
  ctx.scale(dpr, dpr);
  ctx.translate(reach, reach);
  const main = whales[share[0][0]];
  const glow = document.createElement("canvas");
  glow.width = glow.height = c.width;
  const haze = glow.getContext("2d");
  haze.scale(dpr, dpr);
  haze.translate(reach, reach);
  const halo = haze.createRadialGradient(0, 0, r * 0.5, 0, 0, reach);
  halo.addColorStop(0, `${main.color}b0`);
  halo.addColorStop(0.45, `${main.color}40`);
  halo.addColorStop(1, `${main.color}00`);
  haze.fillStyle = halo;
  haze.fillRect(-reach, -reach, reach * 2, reach * 2);
  if (dot.n === 1) {
    traceShape(ctx, main.shape, 0, 0, r);
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#04203a";
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = main.color;
    ctx.fill();
  } else {
    ctx.beginPath(); ctx.arc(0, 0, r + 1.5, 0, Math.PI * 2);
    ctx.fillStyle = "#04203a"; ctx.fill();
    let turn = -Math.PI / 2;
    share.forEach(([id, n]) => {
      const end = turn + (n / dot.n) * Math.PI * 2;
      ctx.beginPath(); ctx.arc(0, 0, r - 2, turn, end);
      ctx.strokeStyle = whales[id].color; ctx.lineWidth = 4; ctx.stroke();
      turn = end;
    });
    ctx.fillStyle = "#fff";
    ctx.font = `700 ${Math.min(19, 13 + r * 0.17)}px Atkinson, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(dot.n, 0, 1);
  }
  const made = { body: c, glow, reach };
  if (sprites.size > 900) sprites.clear();
  sprites.set(key, made);
  return made;
}

export function drawDots(ctx, dots, view, whales, { alpha = 1, time = null, chosen = null } = {}) {
  if (alpha <= 0) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  // Big groups go underneath so a lone sighting is never hidden.
  const placed = dots.map((dot) => ({ dot, at: toScreen(view, dot.at), ...sprite(dot, whales, dpr) }));
  for (const { dot, at: [x, y], glow, reach } of placed) {
    ctx.globalAlpha = alpha * (time === null ? 0.85 : 0.75 + 0.25 * Math.sin(time / 900 + dot.beat));
    ctx.drawImage(glow, x - reach, y - reach, reach * 2, reach * 2);
  }
  ctx.globalAlpha = alpha;
  for (const { dot, at: [x, y], body, reach } of placed) {
    ctx.drawImage(body, x - reach, y - reach, reach * 2, reach * 2);
    if (dot === chosen) {
      ctx.beginPath(); ctx.arc(x, y, dot.r + 8, 0, Math.PI * 2);
      ctx.strokeStyle = "#ffe3a6"; ctx.lineWidth = 3; ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

/** The nearest dot to a tap. Every dot answers within at least a 44 by 44 pixel area. */
export function dotAt(dots, view, x, y) {
  let best = null;
  let bestGap = Infinity;
  for (const dot of dots) {
    const [dx, dy] = toScreen(view, dot.at);
    const gap = Math.hypot(dx - x, dy - y);
    if (gap <= Math.max(24, dot.r + 8) && gap - dot.r < bestGap) { best = dot; bestGap = gap - dot.r; }
  }
  return best;
}
