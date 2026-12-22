// The searchable "City or place" box, with a map for places that are not listed.
import { esc } from "./data.js";
import { pinMap } from "./pinmap.js";
import { plain, toPlace, where } from "./sightings.js";

export const cityHTML = `<input id="f-city" type="text" role="combobox" aria-expanded="false" aria-controls="f-cities" placeholder="Search for a city or place" maxlength="100" autocapitalize="words" autocorrect="off" spellcheck="false" enterkeyhint="search">
          <p class="wrong" hidden></p><ul id="f-cities" class="found" aria-label="Matching places" hidden></ul>
          <div class="choose-map" hidden><p class="choose-words"></p><div class="choose-frame"></div></div>`;

/** field holds cityHTML. recent() gives places to offer first; onPick is told whenever the chosen place changes. */
export function cityField(field, { cities, whales, recent = () => [], onPick = () => {} }) {
  const $ = (q) => field.querySelector(q);
  const city = $("#f-city");
  const found = $("#f-cities");
  let picked = null;
  let picker = null;
  let hits = [];

  function stopMap() {
    picker?.stop();
    picker = null;
    $(".choose-map").hidden = true;
    $(".choose-frame").innerHTML = "";
  }
  function closeFound() { found.hidden = true; found.innerHTML = ""; city.setAttribute("aria-expanded", "false"); }
  function set(p) {
    picked = p;
    city.value = p ? where(p) : "";
    closeFound();
    stopMap();
    onPick(p);
  }
  function search(text) {
    const q = plain(text).replace(/,/g, "");
    if (!q) {
      const first = recent();
      return [...first, ...cities.filter((c) => c.tier === 0 && !first.some((p) => where(p) === where(c)))];
    }
    const rank = (c) => (c.key.startsWith(q) ? 0 : c.key.split(/[\s-]+/).some((x) => x.startsWith(q)) ? 1 : c.wide.replace(/,/g, "").includes(q) ? 2 : 9);
    return cities.map((c, i) => ({ c, i, r: rank(c) })).filter((x) => x.r < 9)
      .sort((a, b) => (a.r === 2) - (b.r === 2) || (a.c.tier === 0 ? 0 : 1) - (b.c.tier === 0 ? 0 : 1) || a.r - b.r || a.c.tier - b.c.tier || a.i - b.i).slice(0, 8).map((x) => x.c);
  }
  function look() {
    hits = search(city.value);
    const typed = city.value.trim();
    found.innerHTML = hits.map((c, i) => `<li><button type="button" data-hit="${i}"><strong>${esc(c.name)}</strong> <span>${esc(c.region)}</span></button></li>`).join("")
      + (typed ? `<li><button type="button" class="own"><strong>Use “${esc(typed)}”</strong> <span>and set it on a map</span></button></li>` : "");
    found.hidden = false;
    city.setAttribute("aria-expanded", "true");
  }
  function ownPlace(name) {
    set(null);
    city.value = name;
    const hint = { coast: "Tap the map where you were, or choose World.", world: "Tap near the place to zoom in.", near: "Now tap the exact place." };
    $(".choose-map").hidden = false;
    $(".choose-words").textContent = hint.coast;
    picker = pinMap($(".choose-frame"), whales, { onPick(at, step) {
      if (!at) { $(".choose-words").textContent = hint[step]; return; }
      picked = { name, region: "", ...at, own: true };
      $(".choose-words").textContent = `“${name}” is set. Tap again to move it.`;
      onPick(picked);
    } });
  }
  city.addEventListener("focus", () => { if (picker) return; if (!picked) look(); else city.select(); });
  city.addEventListener("input", () => {
    if (picker) stopMap();
    if (picked) { picked = null; onPick(null); }
    look();
  });
  city.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeFound();
    if (e.key === "Enter") { e.preventDefault(); if (!found.hidden && hits[0]) set(toPlace(hits[0])); city.blur(); }
  });
  found.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.matches(".own")) ownPlace(city.value.trim()); else set(toPlace(hits[+b.dataset.hit]));
  });
  return {
    input: city, set, closeFound,
    get place() { return picked; },
    /** What is missing, in words, or nothing if a place has been chosen. */
    missing: () => (picked ? "" : picker ? "Tap the map to set this place." : city.value.trim() ? "Choose a place from the list, or set your own on a map." : "Enter a city or place."),
    inspect: () => picker?.inspect(),
    stop: () => picker?.stop(),
  };
}
