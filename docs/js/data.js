// Loading, dates and small helpers shared by every screen.
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July",
  "August", "September", "October", "November", "December"];
export const SHORT = MONTHS.map((m) => m.slice(0, 3));
export const RANK = { Peak: 3, Good: 2, Possible: 1, Rare: 0 };

const loaded = new Map();

/** Fetch a data file once. A failure is forgotten, so "Try again" really tries again. */
export function load(name) {
  if (!loaded.has(name)) {
    const job = fetch(`data/${name}.json`).then((r) => {
      if (!r.ok) throw new Error(`${name} ${r.status}`);
      return r.json();
    });
    job.catch(() => loaded.delete(name));
    loaded.set(name, job);
  }
  return loaded.get(name);
}

export const loadAll = (...names) => Promise.all(names.map(load));

/** Today on the Central Coast, or the date given as ?date=2027-08-15 for testing. */
export function today() {
  const test = new URLSearchParams(location.search).get("date");
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(test || "");
  if (m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) {
    return { year: +m[1], month: +m[2] - 1, day: +m[3] };
  }
  const parts = {};
  new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles", year: "numeric", month: "numeric", day: "numeric",
  }).formatToParts(new Date()).forEach((p) => { parts[p.type] = +p.value; });
  return { year: parts.year, month: parts.month - 1, day: parts.day };
}

export function longDate({ year, month, day }) {
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" })
    .format(new Date(Date.UTC(year, month, day)));
  return `${weekday}, ${MONTHS[month]} ${day}`;
}

/** "2023-08-26" becomes "August 26, 2023"; "2023-08" becomes "August 2023". */
export function sightingDate(text) {
  const [y, m, d] = text.split("-");
  return d ? `${MONTHS[m - 1]} ${+d}, ${y}` : `${MONTHS[m - 1]} ${y}`;
}

export const monthOf = (s) => +s.date.slice(5, 7) - 1;
export const count = (n, one, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

const SAFE = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
export const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => SAFE[c]);

export function link(url, text) {
  const safe = /^https?:\/\//.test(url || "") ? url : "";
  return safe ? `<a href="${esc(safe)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text);
}

const PHRASE = { Peak: "Peak season", Good: "Good month", Possible: "Possible", Rare: "Rare this month" };

/** Rating as a word plus one to three little waves. Orca is always a lucky sighting. */
export function ratingBadge(level, id) {
  const waves = [1, 2, 3].map((i) => `<path class="${i <= RANK[level] ? "on" : "off"}" d="M${i * 17 - 15} 9c2.6-6 5.4-6 7.5 0s4.9 6 7.5 0"/>`).join("");
  const words = id === "orca" ? "A lucky sighting" : PHRASE[level];
  return `<span class="rating r-${level.toLowerCase()}"><svg viewBox="0 0 54 18" width="54" height="18" aria-hidden="true">${waves}</svg>${words}</span>`;
}

/** A photo that shows a gentle message in its place if it cannot load. */
export function photo(credit, { small = false, eager = false } = {}) {
  const [x, y] = credit.focus;
  return `<img class="photo" src="${esc(small ? credit.small : credit.file)}" alt="${esc(credit.alt)}" `
    + `style="object-position:${x}% ${y}%" ${eager ? "" : 'loading="lazy"'} decoding="async">`;
}

export function photoCredit(c) {
  const licence = c.license_url ? link(c.license_url, c.license) : esc(c.license);
  return `Photo: ${link(c.source, c.author)}, ${licence}`;
}
