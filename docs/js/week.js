// This Week: which whales are most likely now, and the best days to look.
import { PHRASE, RANK, esc, loadAll, longDate, photo, photoCredit, today } from "./data.js";
import { mount } from "./forecast.js";

const SCALE = ["Rare", "Possible", "Good", "Peak"];
const reach = (level) => (RANK[level] + 1) / 4;       // Rare is a quarter of the way, Peak is all of it

export async function render(page) {
  const [book, seasons, week, credits, monthly, sides] = await loadAll("whales", "seasons", "week", "credits", "monthly", "sideviews");
  const now = today();
  const level = (id) => seasons.species[id].months[now.month];
  const seen = (id) => monthly.species[id].sightings[now.month];
  // The rating decides, then local sightings for the month, then the fixed order of the list.
  const ranked = [...book.order].sort((a, b) => RANK[level(b)] - RANK[level(a)] || seen(b) - seen(a) || book.order.indexOf(a) - book.order.indexOf(b));

  const row = (id, i) => {
    const whale = book.whales[id];
    const side = sides.whales[id];
    const words = week.whales[id];
    const pic = i ? null : credits.photos.find((p) => p.id === id);
    const short = whale.name.toLowerCase();
    return `<li class="trail-row" style="--whale:${whale.color};--reach:${reach(level(id))};--turn:${i}">
      <button type="button" class="trail" aria-expanded="${!i}" aria-controls="about-${id}">
        <span class="trail-rank">${i + 1}</span>
        <span class="trail-name"><strong>${esc(whale.name)}</strong><span>${PHRASE[level(id)]}</span></span>
        <span class="trail-water" aria-hidden="true"><span class="trail-swim">${wake(id)}<img src="${esc(side.file)}" width="${side.width}" height="${side.height}" alt=""></span></span>
        <svg class="trail-more" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7"/></svg>
      </button>
      <div class="trail-panel${pic ? " with-photo" : ""}" id="about-${id}"${i ? " hidden" : ""}>
        ${pic ? `<figure><div>${photo(pic, { small: true, eager: true })}</div><figcaption class="credit">${photoCredit(pic)}</figcaption></figure>` : ""}
        <div class="trail-words"><p class="lead">${esc(words.now[now.month])}</p>
          <dl><div><dt>${esc(words.seen)}</dt><dd>${esc(words.why)}</dd></div><div><dt>What to look for</dt><dd>${esc(words.look)}</dd></div></dl>
          <a class="button" href="#/whales/${id}">More viewing details on the ${esc(short)}</a></div>
      </div></li>`;
  };

  page.dataset.title = "This Week";
  page.innerHTML = `
    <section class="panel likely" aria-labelledby="likely">
      <div class="likely-head"><h1 id="likely">Most likely this week</h1><p>${longDate(now)}</p></div>
      <div class="trail-scale" aria-hidden="true">${SCALE.map((l) => `<span style="--reach:${reach(l)}">${l}</span>`).join("")}</div>
      <ol class="trails">${ranked.map(row).join("")}</ol>
      <p class="quiet">${esc(week.line)}</p>
    </section>
    <section class="panel block ahead"></section>`;

  page.querySelector(".trails").addEventListener("click", (e) => {
    const b = e.target.closest(".trail");
    if (!b) return;
    const open = b.getAttribute("aria-expanded") !== "true";
    b.setAttribute("aria-expanded", open);
    page.querySelector(`#${b.getAttribute("aria-controls")}`).hidden = !open;
  });

  // The forecast looks after itself. If it cannot start, the chart above is unaffected.
  const ahead = page.querySelector(".ahead");
  let stop = null;
  let left = false;
  mount(ahead).then((done) => { stop = done; if (left) stop(); }).catch((err) => {
    console.warn("Forecast could not start:", err);
    ahead.innerHTML = "<h2>Best days ahead</h2><p>The forecast could not load. The rest of the app still works.</p>";
  });
  return () => { left = true; stop?.(); };
}

/** The water a whale has disturbed: widest and faintest at the far end. */
function wake(id) {
  return `<svg class="wake" aria-hidden="true"><defs>
    <pattern id="wake-${id}" width="96" height="40" patternUnits="userSpaceOnUse">
      <path d="M0 9c16-7 32-7 48 0s32 7 48 0v22c-16 7-32 7-48 0s-32-7-48 0z" fill="var(--whale)"/>
      <path d="M0 16c12-4 24-4 36 0s24 4 36 0 16-4 24 0M6 25c14-4 26-4 40 0s28 4 44 0" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.6" stroke-linecap="round"/></pattern>
    <linearGradient id="fade-${id}"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".55" stop-color="#fff" stop-opacity=".7"/><stop offset=".95" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <mask id="mask-${id}"><rect width="100%" height="40" fill="url(#fade-${id})"/></mask></defs>
    <rect width="100%" height="40" fill="url(#wake-${id})" mask="url(#mask-${id})"/></svg>`;
}
