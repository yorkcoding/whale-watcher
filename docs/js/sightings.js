// Small things shared by every screen that shows or records your own sightings.
import { MONTHS } from "./data.js";

export const OTHER = { name: "Other or not sure", color: "#b9ccd6", shape: "circle" };
export const plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f\u02bb\u02bc'’.]/g, "").toLowerCase().trim();
export const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const longDay = (text) => { const [y, m, d] = text.split("-"); return `${MONTHS[m - 1]} ${+d}, ${y}`; };
export const where = (p) => (p.region ? `${p.name}, ${p.region}` : p.name);

/** Every listed place: local towns first, then the Global tab's destinations, then world cities by size. */
export const listPlaces = (places, spots) => [...places.towns.map((p) => [...p, 0]), ...spots.places.map((d) => [d.name, d.country, d.lat, d.lon, 1]), ...places.cities.map((p) => [...p, 2])]
  .map(([name, region, lat, lon, tier]) => ({ name, region, lat, lon, tier, key: plain(name), wide: plain(`${name} ${region}`) }));
export const toPlace = ({ name, region, lat, lon, own = false }) => ({ name, region, lat, lon, own });

const RAD = Math.PI / 180;
/** The listed place nearest to a position, and how many miles away it is. */
export function nearest(cities, lat, lon) {
  let best = null;
  let least = Infinity;
  cities.forEach((c) => {
    const a = Math.sin(((c.lat - lat) * RAD) / 2) ** 2 + Math.cos(lat * RAD) * Math.cos(c.lat * RAD) * Math.sin(((c.lon - lon) * RAD) / 2) ** 2;
    if (a < least) { least = a; best = c; }
  });
  return { place: best, miles: 3959 * 2 * Math.asin(Math.min(1, Math.sqrt(least))) };
}
