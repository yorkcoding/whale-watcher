// The gallery, and one page for each whale.
import { MONTHS, count, esc, link, load, loadAll, photo, photoCredit, ratingBadge, today } from "./data.js";
import { ring, ringKey } from "./ring.js";
import { shapeSVG } from "./shapes.js";
import { sketch } from "./sketch.js";
import { fit } from "./projection.js";

export async function render(page, { id }) {
  const [book, seasons, credits] = await loadAll("whales", "seasons", "credits");
  return book.whales[id] ? one(page, id, book, seasons, credits) : gallery(page, book, credits);
}

function gallery(page, book, credits) {
  page.dataset.title = "Whales";
  page.innerHTML = `<div class="page-title"><h1>The whales</h1><p>Six you might meet along this coast</p></div>
    <div class="gallery">${book.order.map((id) => {
    const w = book.whales[id];
    return `<a class="card" href="#/whales/${id}">${photo(credits.photos.find((p) => p.id === id), { small: true })}
      <div class="card-words"><h2>${shapeSVG(w, 26)}${esc(w.name)}</h2><p>${esc(w.tagline)}</p></div></a>`;
  }).join("")}</div>`;
}

function one(page, id, book, seasons, credits) {
  const whale = book.whales[id];
  const now = today().month;
  const levels = seasons.species[id].months;
  const pic = credits.photos.find((p) => p.id === id);
  const sources = [...new Map([...whale.sources.map((k) => book.sources[k]), ...seasons.species[id].sources].map((s) => [s.url, s])).values()];

  page.dataset.title = whale.name;
  page.innerHTML = `
    <a class="back" href="#/whales"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4l-8 8 8 8"/></svg>All whales</a>
    <article>
      <div class="portrait">${photo(pic, { eager: true })}
        <div class="portrait-words"><h1>${esc(whale.name)}</h1><p class="latin">${esc(whale.latin)}</p><p class="lead">${esc(whale.tagline)}</p></div></div>
      <p class="credit under-photo">${photoCredit(pic)}</p>
      <div class="pair">
        <section class="panel"><h2>Through the year</h2>${ring(whale, levels, now, id)}${ringKey(levels, whale.color)}</section>
        <section class="panel"><h2>How to recognize it</h2>
          ${sketch(id)}<p class="sketch-note">A simple drawing, not to scale</p>
          <dl class="signs"><div><dt>Size</dt><dd>${esc(whale.size)}</dd></div><div><dt>Blow</dt><dd>${esc(whale.blow)}</dd></div>
            <div><dt>Back</dt><dd>${esc(whale.back)}</dd></div><div><dt>Tail</dt><dd>${esc(whale.tail)}</dd></div></dl></section>
      </div>
      <p class="delight">${esc(whale.delight)}</p>
      <section class="panel"><h2>Along this coast</h2><p class="lead">${esc(whale.coast)}</p></section>
      <section class="block panel"><h2>Where people have seen them</h2>
        <div class="minimap"><canvas role="img" aria-label="Small map of ${esc(whale.name)} sightings"></canvas></div>
        <div class="minimap-words"><p>Drawing the map…</p></div></section>
      <section class="block panel"><h2>Where these facts come from</h2><ul class="about-list">${sources.map((s) => `<li class="source">${link(s.url, s.title)}</li>`).join("")}</ul></section>
    </article>`;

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
    words.innerHTML = `<p>${esc(note)}</p><a class="button" href="#/map?species=${id}&all">Explore on the big map</a>`;
  };
  const attempt = () => draw().catch((err) => {
    console.warn("Small map could not load:", err);
    page.querySelector(".minimap").hidden = true;
    words.innerHTML = '<p>The little map couldn\'t load just now. Everything else on this page still works.</p><button class="button" type="button">Try again</button>';
    words.querySelector("button").onclick = () => { page.querySelector(".minimap").hidden = false; attempt(); };
  });
  page.addEventListener("shown", attempt);
  return () => { gone = true; watch?.disconnect(); };
}
