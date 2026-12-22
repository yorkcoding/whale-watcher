// The gallery, and one page for each whale.
import { count, esc, link, load, loadAll, photo, photoCredit, today } from "./data.js";
import { ring, ringKey } from "./ring.js";
import { shapeSVG } from "./shapes.js";
import { sketch } from "./sketch.js";
import { fit } from "./projection.js";

const VIEW = { months: "Best months", where: "Shore or boat", blow: "Blow", surface: "At the surface", dive: "Dive pattern", back: "Back and fin" };
const FACTS = { length: "Length", weight: "Weight", lifespan: "Lifespan", diet: "Diet and feeding", diving: "Dive depth and duration", speed: "Speed",
  migration: "Migration", sounds: "Sounds", social: "Social behavior", calves: "Calves", population: "Population", status: "Conservation status", threats: "Main threats" };

export async function render(page, { id }) {
  const [book, seasons, credits] = await loadAll("whales", "seasons", "credits");
  return book.whales[id] ? one(page, id, book, seasons, credits) : gallery(page, book, credits);
}

function gallery(page, book, credits) {
  const cards = (ids) => `<div class="gallery">${ids.map((id) => {
    const w = book.whales[id];
    return `<a class="card" href="#/whales/${id}">${photo(credits.photos.find((p) => p.id === id), { small: true })}
      <div class="card-words"><h3>${shapeSVG(w, 26)}${esc(w.name)}</h3><p>${esc(w.tagline)}</p></div></a>`;
  }).join("")}</div>`;
  page.dataset.title = "Whales";
  page.innerHTML = `<div class="page-title"><h1>Whales</h1><p>Viewing details and facts for 14 species</p></div>
    <section class="group"><h2>Central California coast</h2>${cards(book.order)}</section>
    <section class="block group"><h2>Elsewhere in the world</h2>${cards(book.world)}</section>`;
}

function one(page, id, book, seasons, credits) {
  const whale = book.whales[id];
  const local = book.order.includes(id);
  const levels = local && seasons.species[id].months;
  const pic = credits.photos.find((p) => p.id === id);

  // Each fact names its source beside it; the full titles are listed at the end.
  const used = new Map();
  const cite = (keys) => {
    if (!keys.length) return "";
    const names = new Map(keys.map((k) => { used.set(book.sources[k].url, book.sources[k]); return [book.sources[k].title.split(/[:(]/)[0].trim(), book.sources[k].url]; }));
    return `<small class="from">Source: ${[...names].map(([name, url]) => link(url, name)).join(", ")}</small>`;
  };
  const rows = (labels, from) => Object.entries(labels).map(([key, label]) => `<div><dt>${label}</dt><dd>${esc(from[key].text)}${cite(from[key].from)}</dd></div>`).join("");

  page.dataset.title = whale.name;
  const viewing = `<section class="panel"><h2>Viewing details</h2><dl class="facts">${rows(VIEW, whale.view)}</dl>
      <h3 class="confused">Commonly confused with</h3><dl class="facts">${whale.confused.map((c) => `<div><dt>${esc(c.name)}</dt><dd>${esc(c.text)}${cite(c.from)}</dd></div>`).join("")}</dl></section>`;
  const facts = `<section class="panel block"><h2>Facts</h2><dl class="facts">${rows(FACTS, whale.facts)}</dl></section>
      <section class="panel block"><h2>Notable facts</h2><ul class="notable">${whale.notable.map((n) => `<li><p>${esc(n.text)}</p>${cite(n.from)}</li>`).join("")}</ul></section>`;
  const place = local
    ? `<section class="panel block"><h2>Along this coast</h2><p class="lead">${esc(whale.range)}</p></section>
      <section class="block panel"><h2>Local sightings</h2>
        <div class="minimap"><canvas role="img" aria-label="Small map of ${esc(whale.name)} sightings"></canvas></div>
        <div class="minimap-words"><p>Loading the map…</p></div></section>`
    : `<section class="panel block"><h2>Where it lives</h2><p class="lead">${esc(whale.range)}</p>
        <a class="button spaced" href="#/global?species=${id}">See ${esc(whale.plural)} on the global map</a></section>`;
  if (local) seasons.species[id].sources.forEach((s) => used.set(s.url, s));

  page.innerHTML = `
    <a class="back" href="#/whales"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4l-8 8 8 8"/></svg>All whales</a>
    <article>
      <div class="portrait">${photo(pic, { eager: true })}
        <div class="portrait-words"><h1>${esc(whale.name)}</h1><p class="latin">${esc(whale.latin)}</p><p class="lead">${esc(whale.tagline)}</p></div></div>
      <p class="credit under-photo">${photoCredit(pic)}</p>
      ${viewing}
      ${local ? `<div class="pair">
        <section class="panel"><h2>Through the year here</h2>${ring(whale, levels, today().month)}${ringKey(levels, whale.color)}
          <p class="quiet ring-note">${esc(seasons.species[id].why)}</p></section>
        <section class="panel"><h2>Blow and back</h2>${sketch(id)}<p class="sketch-note">A simple drawing, not to scale</p></section>
      </div>` : ""}
      ${facts}
      ${place}
      <section class="block panel"><h2>Sources</h2><ul class="about-list">${[...used.values()].sort((a, b) => a.title.localeCompare(b.title)).map((s) => `<li class="source">${link(s.url, s.title)}</li>`).join("")}</ul></section>
    </article>`;
  if (!local) return null;

  let watch = null;
  let gone = false;
  const words = page.querySelector(".minimap-words");
  const draw = async () => {
    const [coast, sky, { makeArt, sizeCanvas }, { drawDots, group }] = await Promise.all([
      load("coast"), load("sightings"), import("./mapart.js"), import("./dots.js")]);
    const mine = sky.sightings.filter((s) => s.species === id);
    const art = await makeArt(coast);
    await Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 1200))]);
    if (gone) return;
    const frame = page.querySelector(".minimap");
    const canvas = frame.querySelector("canvas");
    const paint = () => {
      const { width: w, height: h } = frame.getBoundingClientRect();
      if (!w) return;
      const view = fit([-122, 34.5, -120.4, 36], { x: 12, y: 14, w: w - 24, h: h - 28 }, 0.42);
      const ctx = sizeCanvas(canvas, w, h);
      art.water(ctx, view, w, h);
      // The land is painted on its own sheet, since it clears what is under it.
      const sheet = document.createElement("canvas");
      const top = sizeCanvas(sheet, w, h);
      art.glow(top, view, w, h);
      ctx.drawImage(sheet, 0, 0, w, h);
      art.land(top, view, w, h);
      const dots = group(mine, view).sort((a, b) => b.n - a.n);
      const spots = art.placeNames(view, w, h, [dots], 18);
      art.names(top, view, Object.fromEntries(spots.map((t) => [t.name, t])), 18);
      ctx.drawImage(sheet, 0, 0, w, h);
      drawDots(ctx, dots, view, book.whales);
    };
    watch = new ResizeObserver(paint);
    watch.observe(frame);
    const note = whale.few ? whale.few.replace("{n}", mine.length)
      : `${count(mine.length, "mapped sighting")} from all years combined. Dots show where people reported whales, not everywhere whales were.`;
    words.innerHTML = `<p>${esc(note)}</p><div class="buttons"><a class="button" href="#/map?species=${id}&all">Open the Coast Map</a><a class="button second" href="#/global?species=${id}">See the global map</a></div>`;
  };
  const attempt = () => draw().catch((err) => {
    console.warn("Small map could not load:", err);
    page.querySelector(".minimap").hidden = true;
    words.innerHTML = '<p>The map could not load. The rest of this page still works.</p><button class="button" type="button">Try again</button>';
    words.querySelector("button").onclick = () => { page.querySelector(".minimap").hidden = false; attempt(); };
  });
  page.addEventListener("shown", attempt);
  return () => { gone = true; watch?.disconnect(); };
}
