// This Week: the whale to look for now, and where to stand.
import { MONTHS, RANK, esc, link, loadAll, longDate, photo, photoCredit, ratingBadge, today } from "./data.js";
import { shapeSVG } from "./shapes.js";

export async function render(page) {
  const [book, seasons, week, credits] = await loadAll("whales", "seasons", "week", "credits");
  const now = today();
  const level = (id) => seasons.species[id].months[now.month];
  const picture = (id) => credits.photos.find((p) => p.id === id);

  // The highest rating wins. The order of the list settles any tie.
  const star = book.order.reduce((best, id) => (RANK[level(id)] > RANK[level(best)] ? id : best));
  const others = book.order.filter((id) => id !== star && RANK[level(id)] >= RANK.Possible)
    .sort((a, b) => RANK[level(b)] - RANK[level(a)]);

  const entry = week.months[now.month];
  // If seasons.json is edited and the star changes, fall back to that whale's own words.
  const words = entry.whale === star ? entry[now.day <= 15 ? "early" : "late"] : [book.whales[star].coast];
  const whale = book.whales[star];

  page.dataset.title = "This Week";
  page.innerHTML = `
    <div class="page-title"><h1>This week</h1><p>${longDate(now)}</p></div>
    <article class="feature">
      <div class="feature-photo">${photo(picture(star), { eager: true })}</div>
      <div class="feature-words">
        ${ratingBadge(level(star), star)}
        <h2>${esc(whale.name)}</h2>
        ${words.map((p) => `<p class="lead">${esc(p)}</p>`).join("")}
        <a class="button" href="#/whales/${star}">Meet the ${esc(whale.name.toLowerCase())}</a>
      </div>
    </article>
    <p class="credit under-photo">${photoCredit(picture(star))}</p>
    ${others.length ? `<section class="block"><h2>Also here in ${MONTHS[now.month]}</h2>
      <div class="cards">${others.map((id) => `<a class="card" href="#/whales/${id}">
        ${photo(picture(id), { small: true })}
        <div class="card-words"><h3>${shapeSVG(book.whales[id], 22)}${esc(book.whales[id].name)}</h3>${ratingBadge(level(id), id)}</div></a>`).join("")}
      </div></section>` : ""}
    <section class="block panel"><h2>Where to watch from shore</h2>
      <ul class="spots">${week.spots.map((s) => `<li class="spot"><h3>${esc(s.name)}</h3><p class="town">${esc(s.town)}</p><p>${esc(s.why)}</p>
        <a class="button" href="${esc(s.maps)}" target="_blank" rel="noopener" aria-label="Open ${esc(s.name)} in Maps">Open in Maps</a></li>`).join("")}</ul>
      <p class="spots-note">${esc(week.spots_note)}</p>
      <p class="quiet">Viewing spots from ${link(week.spots_source.url, week.spots_source.title)}.</p>
    </section>`;
}
