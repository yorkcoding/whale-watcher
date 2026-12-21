// The one projection used for land, labels and sightings alike.
// Longitude is shortened by the cosine of latitude so the coast keeps its true shape.
export const LAT0 = 35.25;
export const LON0 = -121.2;
const SQUEEZE = Math.cos((LAT0 * Math.PI) / 180);

/** Longitude and latitude to flat map units (one unit is one degree of latitude, y points down). */
export const project = (lon, lat) => [(lon - LON0) * SQUEEZE, LAT0 - lat];

/** Map units to screen pixels. A view is { scale, x, y }, with x and y at the top left corner. */
export const toScreen = (view, [x, y]) => [(x - view.x) * view.scale, (y - view.y) * view.scale];

/** The view that fits [west, south, east, north] inside a screen box; lean 0 is left, 1 is right. */
export function fit([west, south, east, north], box, lean = 0.5) {
  const [x0, y0] = project(west, north);
  const [x1, y1] = project(east, south);
  const scale = Math.min(box.w / (x1 - x0), box.h / (y1 - y0));
  const spareX = box.w - (x1 - x0) * scale;
  const spareY = box.h - (y1 - y0) * scale;
  return { scale, x: x0 - (box.x + spareX * lean) / scale, y: y0 - (box.y + spareY / 2) / scale };
}

/** A smooth zoom between two views of a w by h screen, t from 0 to 1. */
export function between(a, b, t, w, h) {
  const mid = (v) => [v.x + w / 2 / v.scale, v.y + h / 2 / v.scale];
  const [ax, ay] = mid(a);
  const [bx, by] = mid(b);
  const scale = a.scale * (b.scale / a.scale) ** t;
  const near = Math.abs(b.scale / a.scale - 1) < 0.02;
  const u = near ? t : (1 / scale - 1 / a.scale) / (1 / b.scale - 1 / a.scale);
  return { scale, x: ax + (bx - ax) * u - w / 2 / scale, y: ay + (by - ay) * u - h / 2 / scale };
}
