// The world map: five ready-painted views and the projections that go with them.
// The projections match scripts/build_world.py. Every position is in the view's own
// units, 10,000 across the picture, with y pointing down.
import { load } from "./data.js";
import { sizeCanvas } from "./mapart.js";
import { between } from "./projection.js";

export const REGIONS = { world: "World", "north-pacific": "North Pacific", "north-atlantic": "North Atlantic", "southern-ocean": "Southern Ocean", "australia-nz": "Australia & New Zealand" };
const WIDE = 10000;
const RAD = Math.PI / 180;
const A = [1.340264, -0.081106, 0.000893, 0.003796];
const OCEANS = [["Pacific Ocean", -150, 12, 34], ["Atlantic Ocean", -35, 24, 21], ["Indian Ocean", 78, -22, 23], ["Southern Ocean", -120, -58, 21]];

/** Longitude as degrees from the middle of the world view, -180 to 180. */
export const fromMiddle = (lon, middle) => ((((lon - middle + 180) % 360) + 360) % 360) - 180;

function flat(view, lon, lat, away) {
  const phi = lat * RAD;
  if (view.kind === "equal-earth") {
    const t = Math.asin((Math.sqrt(3) / 2) * Math.sin(phi));
    const t2 = t * t;
    const t6 = t2 ** 3;
    const slope = A[0] + 3 * A[1] * t2 + t6 * (7 * A[2] + 9 * A[3] * t2);
    const lam = (away ?? fromMiddle(lon, view.lon)) * RAD;
    return [(2 * Math.sqrt(3) * lam * Math.cos(t)) / (3 * slope), t * (A[0] + A[1] * t2 + t6 * (A[2] + A[3] * t2))];
  }
  const lam = (lon - view.lon) * RAD;
  const s0 = Math.sin(view.lat * RAD);
  const c0 = Math.cos(view.lat * RAD);
  const c = s0 * Math.sin(phi) + c0 * Math.cos(phi) * Math.cos(lam);
  if (c < -0.6) return null;                             // the far side of the world
  const k = Math.sqrt(2 / (1 + c));
  return [k * Math.cos(phi) * Math.sin(lam), k * (c0 * Math.sin(phi) - s0 * Math.cos(phi) * Math.cos(lam))];
}

/** Where a place falls in a view, or null if that view cannot show it. */
export function place(view, lon, lat, away) {
  const at = flat(view, lon, lat, away);
  if (!at) return null;
  const [x0, , x1, y1] = view.rect;
  const unit = (x1 - x0) / WIDE;
  return [(at[0] - x0) / unit, (y1 - at[1]) / unit];
}

/** The longitude and latitude under a point of the world view, or null outside the globe. */
export function whereIs(view, x, y) {
  const [x0, , x1, y1] = view.rect;
  const unit = (x1 - x0) / WIDE;
  const fx = x0 + x * unit;
  const fy = y1 - y * unit;
  let t = fy / A[0];
  for (let i = 0; i < 12; i++) {
    const t2 = t * t;
    const t6 = t2 ** 3;
    t -= (t * (A[0] + A[1] * t2 + t6 * (A[2] + A[3] * t2)) - fy) / (A[0] + 3 * A[1] * t2 + t6 * (7 * A[2] + 9 * A[3] * t2));
  }
  const s = (2 * Math.sin(t)) / Math.sqrt(3);
  const t2 = t * t;
  const lam = (3 * fx * (A[0] + 3 * A[1] * t2 + t2 ** 3 * (7 * A[2] + 9 * A[3] * t2))) / (2 * Math.sqrt(3) * Math.cos(t)) / RAD;
  if (Math.abs(s) > 1 || Math.abs(lam) > 180) return null;
  return { lon: fromMiddle(lam + view.lon, 0), lat: Math.asin(s) / RAD };
}

const tall = (view) => ((view.rect[3] - view.rect[1]) / (view.rect[2] - view.rect[0])) * WIDE;

/** Is this place comfortably inside a view, away from its edges? */
export function shows(view, lon, lat, edge = 700) {
  const at = place(view, lon, lat);
  return !!at && at[0] > edge && at[0] < WIDE - edge && at[1] > edge && at[1] < tall(view) - edge;
}

/** The camera that shows a whole view in a w by h frame. The world fits inside; a region fills the frame. */
export function fitView(view, w, h) {
  const high = tall(view);
  const scale = (view.kind === "equal-earth" ? Math.min : Math.max)(w / WIDE, h / high);
  return { scale, x: WIDE / 2 - w / 2 / scale, y: high / 2 - h / 2 / scale };
}

/** Keep a zoomed camera from sliding off the picture. */
export function hold(cam, view, w, h) {
  const inside = (v, size, all) => (size >= all ? (all - size) / 2 : Math.min(Math.max(v, 0), all - size));
  return { scale: cam.scale, x: inside(cam.x, w / cam.scale, WIDE), y: inside(cam.y, h / cam.scale, tall(view)) };
}

export const onScreen = (cam, [x, y]) => [(x - cam.x) * cam.scale, (y - cam.y) * cam.scale];
export { between };

const pictures = new Map();
const picture = (src) => {
  if (!pictures.has(src)) {
    pictures.set(src, new Promise((done) => {
      const img = new Image();
      img.onload = () => done(img);
      img.onerror = () => { pictures.delete(src); done(null); };     // plain land and sea still work
      img.src = src;
    }));
  }
  return pictures.get(src);
};

export async function loadWorld() {
  const { views } = await load("world");
  // The ocean names are drawn, so their lettering has to be asked for.
  await Promise.race([document.fonts?.load('italic 20px "Caslon Text"'), new Promise((r) => setTimeout(r, 1200))]).catch(() => {});
  const ready = {};
  /** Get a view ready to paint. */
  async function prepare(id) {
    if (ready[id]) return ready[id];
    const view = views[id];
    const img = await picture(view.image);
    const land = new Path2D();
    view.land.forEach((line) => {
      for (let i = 0; i < line.length; i += 2) land[i ? "lineTo" : "moveTo"](line[i], line[i + 1]);
      land.closePath();
    });
    const made = { ...view, id, img, landPath: land };
    if (img) ready[id] = made;
    return made;
  }

  function paint(canvas, view, cam, w, h) {
    const ctx = sizeCanvas(canvas, w, h);
    ctx.fillStyle = "#05213c";
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.scale(cam.scale, cam.scale);
    ctx.translate(-cam.x, -cam.y);
    ctx.imageSmoothingQuality = "high";
    const px = 1 / cam.scale;
    if (view.img) ctx.drawImage(view.img, 0, 0, WIDE, tall(view));
    else { ctx.fillStyle = "#3f6a69"; ctx.fill(view.landPath, "evenodd"); }
    ctx.lineJoin = "round";
    const close = cam.scale * WIDE > 1500 ? 1 : 0.6;
    [[9, 0.07], [4.5, 0.13]].forEach(([width, alpha]) => {
      ctx.strokeStyle = `rgba(150, 250, 240, ${alpha})`;
      ctx.lineWidth = width * close * px;
      ctx.stroke(view.landPath);
    });
    ctx.strokeStyle = "rgba(201, 255, 246, .85)";
    ctx.lineWidth = (close === 1 ? 1.3 : 0.8) * px;
    ctx.stroke(view.landPath);
    ctx.restore();
    if (view.kind === "equal-earth" && cam.scale * WIDE < 1500) {
      ctx.textAlign = "center";
      OCEANS.forEach(([name, lon, lat, size]) => {
        const [x, y] = onScreen(cam, place(view, lon, lat));
        const s = (size * cam.scale * WIDE) / 800;
        ctx.font = `italic 400 ${s}px "Caslon Text", Georgia, serif`;
        ctx.fillStyle = "rgba(205, 243, 250, .5)";
        name.split(" ").forEach((word, i) => ctx.fillText(word, x, y + i * s * 1.05));
      });
    }
  }
  /** Quieten anything drawn over land and put the shoreline back on top. */
  function shore(ctx, view, cam) {
    ctx.save();
    ctx.scale(cam.scale, cam.scale);
    ctx.translate(-cam.x, -cam.y);
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "rgba(0, 0, 0, .62)";
    ctx.fill(view.landPath, "evenodd");
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = "rgba(201, 255, 246, .7)";
    ctx.lineWidth = (cam.scale * WIDE > 1500 ? 1.2 : 0.6) / cam.scale;
    ctx.stroke(view.landPath);
    ctx.restore();
  }
  return { views, prepare, paint, shore };
}
