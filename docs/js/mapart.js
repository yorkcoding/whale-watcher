// The painted map: water, terrain, shoreline and town names.
import { project, toScreen } from "./projection.js";

/** Size a canvas for sharp drawing on Retina screens and return its context in CSS pixels. */
export function sizeCanvas(canvas, w, h) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

const trace = (path, points, close) => {
  points.forEach(([lon, lat], i) => {
    const [x, y] = project(lon, lat);
    if (i) path.lineTo(x, y); else path.moveTo(x, y);
  });
  if (close) path.closePath();
};

const blend = (a, b, t) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(",")})`;
const DEEP = [6, 36, 70];
const SHALLOW = [30, 128, 156];

// The finer terrain picture for the zoomed views: west, south, east, north.
const NEAR = [-121.6, 34.72, -120.0, 35.75];

/** Round off corners, so the drawn bands of water flow. */
function soften(ring) {
  let pts = ring;
  for (let pass = 0; pass < 3; pass++) {
    pts = pts.flatMap(([x, y], i) => {
      const [nx, ny] = pts[(i + 1) % pts.length];
      return [[x * 0.75 + nx * 0.25, y * 0.75 + ny * 0.25], [x * 0.25 + nx * 0.75, y * 0.25 + ny * 0.75]];
    });
  }
  return pts;
}

/** Load a terrain picture. The map still works, with plain land, if it is missing. */
function loadRelief(file) {
  return new Promise((done) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = file;
  });
}

export async function makeArt(coast, { onSharper } = {}) {
  const relief = await loadRelief("img/relief.jpg");
  let near = null;
  if (onSharper) loadRelief("img/relief-near.jpg").then((img) => { near = img; onSharper(); });
  const land = new Path2D();
  coast.land.forEach((r) => trace(land, r, true));
  const shore = new Path2D();
  coast.shore.forEach((l) => trace(shore, l, false));
  const bands = coast.bands.map((b) => {
    const path = new Path2D();
    b.rings.forEach((r) => trace(path, soften(r), true));
    return path;
  });
  const [west, south, east, north] = coast.frame;
  const [fx0, fy0] = project(west, north);
  const [fx1, fy1] = project(east, south);

  const [nx0, ny0] = project(NEAR[0], NEAR[3]);
  const [nx1, ny1] = project(NEAR[2], NEAR[1]);

  // Work in map units, so the same paths serve every zoom.
  const inMap = (ctx, view, draw) => {
    ctx.save();
    ctx.scale(view.scale, view.scale);
    ctx.translate(-view.x, -view.y);
    draw(1 / view.scale);
    ctx.restore();
  };

  return {
    water(ctx, view, w, h) {
      ctx.fillStyle = blend(DEEP, SHALLOW, 0);
      ctx.fillRect(0, 0, w, h);
      inMap(ctx, view, (px) => {
        for (let i = bands.length - 1; i >= 0; i--) {
          ctx.fillStyle = blend(DEEP, SHALLOW, (1 - i / bands.length) ** 1.35);
          ctx.fill(bands[i], "evenodd");
          ctx.strokeStyle = `rgba(160, 235, 245, ${0.05 + 0.1 * (1 - i / bands.length)})`;
          ctx.lineWidth = 1.2 * px;
          ctx.stroke(bands[i]);
        }
      });
      const shade = ctx.createRadialGradient(w * 0.55, h * 0.45, Math.min(w, h) * 0.3, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
      shade.addColorStop(0, "rgba(2, 16, 34, 0)");
      shade.addColorStop(1, "rgba(2, 16, 34, .42)");
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, w, h);
    },

    glow(ctx, view, w, h) {
      ctx.clearRect(0, 0, w, h);
      ctx.lineJoin = ctx.lineCap = "round";
      inMap(ctx, view, (px) => {
        [[44, 0.05], [30, 0.07], [18, 0.11], [10, 0.2], [5, 0.4]].forEach(([width, alpha]) => {
          ctx.strokeStyle = `rgba(150, 250, 240, ${alpha})`;
          ctx.lineWidth = width * px;
          ctx.stroke(shore);
        });
      });
    },

    land(ctx, view, w, h) {
      ctx.clearRect(0, 0, w, h);
      inMap(ctx, view, (px) => {
        ctx.save();
        ctx.clip(land, "evenodd");
        ctx.fillStyle = "#2f6a68";
        ctx.fillRect(fx0, fy0, fx1 - fx0, fy1 - fy0);
        if (relief) {
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(relief, fx0, fy0, fx1 - fx0, fy1 - fy0);
        }
        if (near && view.scale > 700) {
          ctx.globalAlpha = Math.min(1, (view.scale - 700) / 500);
          ctx.drawImage(near, nx0, ny0, nx1 - nx0, ny1 - ny0);
          ctx.globalAlpha = 1;
        }
        // Quieten the land so the sea and the names stay clear, and shade its edge.
        ctx.fillStyle = "rgba(6, 40, 58, .34)";
        ctx.fillRect(fx0, fy0, fx1 - fx0, fy1 - fy0);
        ctx.lineJoin = "round";
        [[16, 0.1], [9, 0.14]].forEach(([width, alpha]) => {
          ctx.strokeStyle = `rgba(255, 236, 180, ${alpha})`;
          ctx.lineWidth = width * px;
          ctx.stroke(shore);
        });
        ctx.restore();
        ctx.lineJoin = ctx.lineCap = "round";
        ctx.strokeStyle = "#c9fff6";
        ctx.lineWidth = 2 * px;
        ctx.stroke(shore);
      });
    },

    /** Where town names go: beside the coast, nudged apart so they never touch,
     *  and moved inland where the given dots would cover them. */
    placeNames(view, w, h, dotSets = [], size = 20) {
      const gap = size * 1.45;
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.font = `600 ${size}px Atkinson, system-ui, sans-serif`;
      const names = coast.towns.map((t) => {
        const [x, y] = toScreen(view, project(t.lon, t.lat));
        return { name: t.name, x, y, ly: y, width: ctx.measureText(t.name).width };
      }).filter((t) => t.x > 0 && t.x < w && t.y > 0 && t.y < h).sort((a, b) => a.y - b.y);
      for (let pass = 0; pass < 40; pass++) {
        for (let i = 1; i < names.length; i++) {
          const short = gap - (names[i].ly - names[i - 1].ly);
          if (short > 0) { names[i - 1].ly -= short / 2; names[i].ly += short / 2; }
        }
      }
      names.forEach((t) => {
        t.lx = t.x + 16;
        for (let again = 0; again < 4; again++) {
          dotSets.forEach((dots) => dots.forEach((d) => {
            const [x, y] = toScreen(view, d.at);
            const reach = d.r + 7;
            if (Math.abs(y - t.ly) < reach + size / 2 && x + reach > t.lx && x - reach < t.lx + t.width) t.lx = x + reach;
          }));
        }
        t.lx = Math.min(t.lx, t.x + 74);
        t.dx = t.lx - t.x;
        t.dy = t.ly - t.y;
        t.box = [t.lx, t.ly - size / 2, t.lx + t.width, t.ly + size / 2];
      });
      return names;
    },

    /** Draw the names. While zooming, they glide from one arrangement to the next. */
    names(ctx, view, places, size = 20) {
      ctx.font = `600 ${size}px Atkinson, system-ui, sans-serif`;
      ctx.textBaseline = "middle";
      coast.towns.forEach((town) => {
        const spot = places[town.name];
        if (!spot) return;
        const [x, y] = toScreen(view, project(town.lon, town.lat));
        const t = { name: town.name, x, y, ly: y + spot.dy };
        const lx = x + spot.dx;
        ctx.globalAlpha = spot.alpha ?? 1;
        ctx.strokeStyle = "rgba(3, 26, 44, .8)";
        ctx.lineWidth = 5;
        ctx.lineJoin = "round";
        if (Math.abs(spot.dy) > 5 || spot.dx > 20) {
          ctx.save();
          ctx.strokeStyle = "rgba(240, 252, 252, .8)";
          ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(t.x, t.y); ctx.lineTo(lx - 3, t.ly); ctx.stroke();
          ctx.restore();
        }
        ctx.strokeText(t.name, lx, t.ly);
        ctx.fillStyle = "#f4fdfc";
        ctx.fillText(t.name, lx, t.ly);
        ctx.beginPath();
        ctx.arc(t.x, t.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = "#ffe3a6";
        ctx.fill();
        ctx.strokeStyle = "#04263d";
        ctx.lineWidth = 2;
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
    },

    oceanName(ctx, x, y, size, alpha) {
      if (alpha <= 0) return;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-0.16);
      ctx.font = `italic 400 ${size}px "Caslon Text", Georgia, serif`;
      ctx.textAlign = "center";
      ctx.fillStyle = `rgba(205, 243, 250, ${alpha})`;
      ctx.fillText("Pacific", 0, 0);
      ctx.fillText("Ocean", size * 0.35, size * 1.15);
      ctx.restore();
    },
  };
}

/** A tile of fine, wavering light for the water, drawn once. */
export function glintTile() {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const ctx = c.getContext("2d");
  ctx.lineCap = "round";
  const wrap = Math.PI * 2 / 512;
  for (let row = 0; row < 16; row++) {
    for (let part = 0; part < 4; part++) {
      const y = row * 32 + ((row * 37 + part * 53) % 22);
      const from = part * 128 + ((row * 71 + part * 29) % 70);
      const length = 34 + ((row * 43 + part * 61) % 58);
      ctx.strokeStyle = `rgba(190, 245, 255, ${0.09 + ((row * 13 + part * 7) % 9) / 90})`;
      ctx.lineWidth = 1.4;
      for (const dx of [0, -512]) {
        ctx.beginPath();
        for (let x = 0; x <= length; x += 4) {
          const at = from + x;
          const wy = y + Math.sin(at * wrap * 9 + row) * 3.2 + Math.sin(at * wrap * 4 + part) * 2;
          if (x) ctx.lineTo(at + dx, wy); else ctx.moveTo(at + dx, wy);
        }
        ctx.stroke();
      }
    }
  }
  return c.toDataURL();
}
