// This Week on a phone: the best day, the seven days in short, and the most likely species.
import { PHRASE, RANK, esc, link, loadAll, rankSpecies, today } from "./data.js";
import { bars, describe, feed, without } from "./forecast.js";
import { reach } from "./week.js";

const chevron = '<svg class="more-mark" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7"/></svg>';
const capital = (s) => s[0].toUpperCase() + s.slice(1);

export async function render(page) {
  const [book, seasons, week, monthly, sides, source] = await Promise.all([loadAll("whales", "seasons", "week", "monthly", "sideviews"), feed()]).then(([a, b]) => [...a, b]);
  const { rules } = source;
  const { month } = today();
  const level = (id) => seasons.species[id].months[month];
  const ranked = rankSpecies(book, seasons, monthly, month);
  const usual = ranked.filter((id) => RANK[level(id)] > RANK.Rare);
  const rare = ranked.length - usual.length;

  const row = (id) => {
    const whale = book.whales[id];
    const words = week.whales[id];
    const side = sides.whales[id];
    return `<li class="brief" data-id="${id}"${usual.includes(id) ? "" : " hidden"}><button type="button" class="brief-row" aria-expanded="false" aria-controls="brief-${id}">
        <img src="${esc(side.file)}" width="${side.width}" height="${side.height}" alt="">
        <span class="brief-name"><strong>${esc(whale.name)}</strong><span>${PHRASE[level(id)]}</span></span>
        <span class="brief-bar" aria-hidden="true"><i style="width:${reach(level(id)) * 100}%;background:${whale.color}"></i></span>${chevron}</button>
      <div class="brief-more" id="brief-${id}" hidden><p>${esc(words.now[month])}</p><p><strong>Look for:</strong> ${esc(words.look[0].toLowerCase() + words.look.slice(1))}</p>
        <a class="button" href="#/whales/${id}">Viewing details</a></div></li>`;
  };

  page.dataset.title = "This Week";
  page.innerHTML = `
    <div class="quick-head"><h1>This week</h1><select class="where" aria-label="Forecast location">${rules.places.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></div>
    <section class="panel quick" aria-live="polite"></section>
    <section class="panel sevens" hidden aria-labelledby="sevens"><div class="seven-head"><h2 id="sevens">7 days</h2><span aria-hidden="true">Morning</span><span aria-hidden="true">Afternoon</span></div><ol></ol></section>
    <section class="panel briefs"><h2>Most likely this week</h2><ol>${ranked.map(row).join("")}</ol>
      ${rare ? `<button type="button" class="button second show-all" aria-expanded="false">Show all ${ranked.length} species</button>` : ""}
      <p class="quiet">${esc(week.line)}</p></section>
    <div class="fine-print"><p>This rates how easy it is to see whales, not whether whales will be present. Not for boating safety.</p>
      <p class="stamp"></p><p>${link("https://open-meteo.com/", "Weather data by Open-Meteo.com")}, ${link("https://creativecommons.org/licenses/by/4.0/", "CC BY 4.0")}, simplified into ratings here. The forecast models are listed in <a href="#/about">About</a>.</p></div>`;

  const $ = (q) => page.querySelector(q);
  const quick = $(".quick");
  const sevens = $(".sevens");
  let opened = "";                 // the day that is open, kept when the forecast updates

  const numbers = (h) => [h.wind === null ? "" : `${h.wind} mph wind`, h.waves === null ? "" : `${h.waves} ft waves`].filter(Boolean).join(", ");
  const cell = (h, best) => (h.over ? `<span class="seven-half"><span class="hidden-words">${capital(h.part)} has passed.</span></span>`
    : `<span class="seven-half${best ? " finest" : ""}"><span class="hidden-words">${capital(h.part)}: </span>${h.step === null ? "No data" : `${bars(h.step)}<b>${h.name}</b>`}</span>`);
  const detail = (h) => {
    const [wind, waves, view] = describe(h, rules);
    return `<section><h3>${capital(h.part)}${h.step === null ? "" : `: ${h.name}`}</h3>${h.step === null ? "<p>Not enough data</p>"
      : `<dl><div><dt>Wind</dt><dd>${esc(wind)}</dd></div><div><dt>Waves</dt><dd>${esc(waves)}</dd></div><div><dt>Visibility</dt><dd>${esc(view)}</dd></div></dl>`}</section>`;
  };

  source.start((now) => {
    $(".where").value = now.place.id;
    sevens.hidden = now.kind !== "ok";
    $(".stamp").textContent = now.stamp || "";
    if (now.kind !== "ok") { quick.innerHTML = `<h2>Best day</h2>${without(now)}`; return; }
    const { best } = now;
    quick.innerHTML = `<h2>Best day</h2>${now.good ? "" : '<p class="none-good">No day is rated Good or better. The best available:</p>'}
      <p class="quick-best">${esc(capital(now.label))}</p><p class="quick-rate">${bars(best.step)}<span><b>${best.name}</b>, ${numbers(best)}</span></p>`;
    const list = now.days.filter((d) => d.halves.some((h) => !h.over));
    sevens.querySelector("ol").innerHTML = list.map((d) => `<li><button type="button" class="seven" aria-expanded="${d.date === opened}" aria-controls="day-${d.date}" data-date="${d.date}">
        <strong>${d.today ? "Today" : `<span aria-hidden="true">${d.name.slice(0, 3)}</span><span class="hidden-words">${d.name}</span>`}</strong>${d.halves.map((h) => cell(h, d === best.day && h.part === best.part)).join("")}${chevron}</button>
      <div class="seven-more" id="day-${d.date}"${d.date === opened ? "" : " hidden"}>${d.halves.filter((h) => !h.over).map(detail).join("")}</div></li>`).join("");
  });

  $(".where").addEventListener("change", (e) => source.choose(e.target.value));
  page.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.matches(".retry")) source.retry();
    else if (b.matches(".show-all")) {
      const on = b.getAttribute("aria-expanded") !== "true";
      b.setAttribute("aria-expanded", on);
      b.textContent = on ? "Show fewer" : `Show all ${ranked.length} species`;
      page.querySelectorAll(".brief").forEach((li) => { li.hidden = !on && !usual.includes(li.dataset.id); });
    } else if (b.matches(".seven, .brief-row")) {
      const on = b.getAttribute("aria-expanded") !== "true";
      if (b.matches(".seven")) {
        page.querySelectorAll('.seven[aria-expanded="true"]').forEach((o) => { o.setAttribute("aria-expanded", false); o.nextElementSibling.hidden = true; });
        opened = on ? b.dataset.date : "";
      }
      b.setAttribute("aria-expanded", on);
      page.querySelector(`#${b.getAttribute("aria-controls")}`).hidden = !on;
    }
  });
  return source.stop;
}
