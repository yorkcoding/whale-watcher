// Best days ahead: how easy it should be to see whales, from a live Open-Meteo forecast.
// The limits behind each rating are in data/forecast.json.
import { esc, link, load } from "./data.js";
import { DEVICE } from "./device.js";

const HOUR = 3600e3;
const WAIT = 12000;
const ZONE = "America/Los_Angeles";
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* the forecast still shows, it is just not kept */ } },
};

const urls = ({ lat, lon }) => {
  const at = `latitude=${lat}&longitude=${lon}&timezone=${encodeURIComponent(ZONE)}&forecast_days=7`;
  return {
    weather: `https://api.open-meteo.com/v1/forecast?${at}&hourly=wind_speed_10m,wind_gusts_10m,visibility,precipitation_probability,weather_code&daily=sunrise,sunset&wind_speed_unit=mph&length_unit=imperial`,
    marine: `https://marine-api.open-meteo.com/v1/marine?${at}&hourly=wave_height,swell_wave_height,swell_wave_period&length_unit=imperial`,
  };
};

async function ask(url) {
  const reply = await fetch(url, { signal: AbortSignal.timeout?.(WAIT), credentials: "omit", referrerPolicy: "no-referrer" });
  if (!reply.ok) throw new Error(`forecast ${reply.status}`);
  const body = await reply.json();
  if (!Array.isArray(body?.hourly?.time)) throw new Error("forecast is not readable");
  return body;
}

/** The local date and time on this coast, as "2026-12-21T08:15". */
const clock = (ms) => new Intl.DateTimeFormat("sv-SE", { timeZone: ZONE, dateStyle: "short", timeStyle: "short" }).format(ms).replace(" ", "T");
const weekday = (date) => DAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];

const numbers = (body, name, hours) => hours.map((i) => body?.hourly?.[name]?.[i]).filter((v) => typeof v === "number" && Number.isFinite(v));
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);

/** Rate one morning or afternoon. from and to are local times such as "2026-12-21T06:58". */
export function rateHalf({ weather, marine }, from, to, rules) {
  const hours = (body) => (body?.hourly?.time || []).flatMap((t, i) => (t >= from && t < to ? [i] : []));
  const w = hours(weather);
  const m = hours(marine);
  const feet = weather?.hourly_units?.visibility === "m" ? 3.28084 : 1;
  const tall = marine?.hourly_units?.wave_height === "m" ? 3.28084 : 1;
  const round = (v, by = 1) => (v === null ? null : Math.round(v * by));
  const wind = round(mean(numbers(weather, "wind_speed_10m", w)));
  const gusts = numbers(weather, "wind_gusts_10m", w);
  const waves = round(mean(numbers(marine, "wave_height", m)), tall);
  const period = round(mean(numbers(marine, "swell_wave_period", m)));
  const views = numbers(weather, "visibility", w).map((v) => (v * feet) / 5280);
  const codes = numbers(weather, "weather_code", w);
  const rain = numbers(weather, "precipitation_probability", w);
  const drop = rules.lower_one_step;
  const fog = codes.some((c) => drop.fog_codes.includes(c)) || views.some((v) => v < drop.visibility_under_miles);
  const wet = rain.length ? Math.max(...rain) : null;
  const half = { wind, gust: gusts.length ? Math.round(Math.max(...gusts)) : null, waves, period, fog, wet, view: mean(views), known: views.length > 0 || codes.length > 0, step: null, name: null };
  if (wind === null && waves === null) return half;
  let step = rules.ratings.findIndex((r) => (r.wind === null || (wind ?? 0) <= r.wind) && (r.waves === null || (waves ?? 0) <= r.waves));
  if (fog || (wet ?? 0) > drop.rain_chance_over_percent) step = Math.min(step + 1, rules.ratings.length - 1);
  half.step = step;
  half.name = rules.ratings[step].name;
  return half;
}

const windWord = (v) => (v <= 3 ? "Nearly calm" : v <= 7 ? "Light wind" : v <= 12 ? "Moderate wind" : v <= 17 ? "Fresh wind" : "Strong wind");
const waveWord = (v) => (v <= 2 ? "Low waves" : v <= 4 ? "Small waves" : v <= 6 ? "Moderate waves" : v <= 9 ? "Large waves" : "Very large waves");
const viewWord = (h) => (h.fog ? "Fog likely" : h.view === null ? (h.known ? "No fog expected" : "Visibility not available") : h.view >= 10 ? "Clear view" : h.view >= 5 ? "Good visibility" : "Haze");

/** The seven days, each with a morning and an afternoon, leaving out any half that has passed. */
export function week(data, rules, now = Date.now()) {
  const here = clock(now);
  const dates = data.weather?.daily?.time || [...new Set((data.marine?.hourly?.time || []).map((t) => t.slice(0, 10)))];
  return dates.map((date, i) => {
    // If sunrise is missing, use hours that are light all year here.
    const rise = data.weather?.daily?.sunrise?.[i] || `${date}T07:30`;
    const set = data.weather?.daily?.sunset?.[i] || `${date}T17:00`;
    const noon = `${date}T12:00`;
    const half = (part, from, to) => ({ part, over: here >= to, ...rateHalf(data, from, to, rules) });
    return { date, name: weekday(date), today: date === here.slice(0, 10), halves: [half("morning", rise, noon), half("afternoon", noon, set)] };
  }).filter((d) => d.date >= here.slice(0, 10));
}

const better = (a, b) => (!b || a.step < b.step || (a.step === b.step && (a.wind ?? 99) + 2 * (a.waves ?? 50) < (b.wind ?? 99) + 2 * (b.waves ?? 50)) ? a : b);
export const open = (halves) => halves.filter((h) => !h.over && h.step !== null);

/** Wind, waves and visibility for a half-day, in words. */
export const describe = (h, rules) => [
  h.wind === null ? "Wind not available" : `${windWord(h.wind)}, ${h.wind} mph${h.gust > h.wind + 7 ? `, gusts to ${h.gust}` : ""}`,
  h.waves === null ? "Waves not available" : `${waveWord(h.waves)}, ${h.waves} ft`,
  viewWord(h) + ((h.wet ?? 0) > rules.lower_one_step.rain_chance_over_percent ? ", rain likely" : ""),
];

/** The forecast for the chosen location, kept up to date. Both layouts draw from this.
 *  start(draw) calls draw with what is known now, and again whenever that changes. */
export async function feed() {
  const rules = await load("forecast");
  let place = rules.places.find((p) => p.id === store.get("forecast-place")) || rules.places[0];
  const fine = rules.ratings.findIndex((r) => r.name === "Good");
  let asking = 0;
  let gone = false;
  let busy = false;
  let show = () => {};

  const key = () => `forecast:${place.id}`;
  const age = (data) => Date.now() - (data?.time || 0);
  const whole = (data) => data?.weather && data?.marine;
  const latest = () => store.get(key()) || kept.get(place.id);

  function look(failed) {
    const data = latest();
    const base = { place, failed, busy: !!busy };
    if (!data) return { ...base, kind: "none" };
    const when = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, weekday: "long", hour: "numeric", minute: "2-digit" }).format(data.time);
    if (age(data) > rules.hide_ratings_after_hours * HOUR) {
      return { ...base, kind: "old", long: new Intl.DateTimeFormat("en-US", { timeZone: ZONE, month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(data.time) };
    }
    let days;
    try { days = week(data, rules); } catch (err) { console.warn("Forecast could not be read:", err); days = []; }
    const all = days.flatMap((d) => open(d.halves).map((h) => ({ ...h, day: d })));
    if (!all.length) return { ...base, kind: "empty" };
    const best = all.reduce((a, b) => (better(b, a) === b ? b : a));
    const stamp = `${failed ? `Could not update. This is the forecast from ${when}.` : `Forecast updated ${when}.`}${whole(data) ? "" : ` The ${data.weather ? "wave" : "wind"} forecast did not load, so ratings use ${data.weather ? "wind" : "waves"} only.`}${whole(data) && all.some((h) => h.wind === null || h.waves === null) ? " Some wind or wave values are missing, so those ratings use the values that are available." : ""}`;
    return { ...base, kind: "ok", days, best, good: best.step <= fine, label: `${best.day.today ? "this" : best.day.name} ${best.part}`, stamp };
  }
  const draw = (failed = false) => { if (!gone) show(look(failed)); };

  async function refresh(force = false) {
    const data = latest();
    if (busy === place.id || (!force && whole(data) && age(data) < rules.refresh_after_hours * HOUR)) return;
    const mine = ++asking;
    const there = place;
    busy = there.id;
    draw();
    const url = urls(there);
    const [weather, marine] = await Promise.allSettled([ask(url.weather), ask(url.marine)]);
    if (weather.value || marine.value) {
      const fresh = { time: Date.now(), weather: weather.value || null, marine: marine.value || null };
      kept.set(there.id, fresh);
      store.set(`forecast:${there.id}`, fresh);
    }
    if (mine !== asking) return;
    busy = false;
    draw(!weather.value && !marine.value);
  }
  const back = () => { if (!document.hidden) { draw(); refresh(); } };
  return {
    rules,
    start(how) {
      show = how;
      document.addEventListener("visibilitychange", back);
      addEventListener("online", back);
      draw();
      refresh();
    },
    choose(id) {
      place = rules.places.find((p) => p.id === id);
      store.set("forecast-place", place.id);
      draw();
      refresh();
    },
    retry: () => refresh(true),
    stop() { gone = true; document.removeEventListener("visibilitychange", back); removeEventListener("online", back); },
  };
}

/** Best days ahead, as shown on an iPad and in the full version on a phone. */
export async function mount(section) {
  const source = await feed();
  const { rules } = source;
  section.innerHTML = `<h2>Best days ahead</h2>
    <div class="places" role="group" aria-label="Choose a location">${rules.places.map((p) => `<button type="button" data-id="${p.id}">${esc(p.name)}</button>`).join("")}</div>
    <div class="outlook" aria-live="polite"></div>
    <p class="caution">This rates how easy it is to see whales, not whether whales will be present. Not for boating safety.</p>
    <details class="how"><summary>How the ratings work</summary>
      <p>Each morning runs from sunrise to noon and each afternoon from noon to sunset, using average wind and average wave height just off ${rules.places.map((p) => esc(p.name)).join(", ").replace(/, ([^,]*)$/, " or $1")}.</p>
      <ul>${rules.ratings.map((r, i) => `<li>${bars(i)}<span><strong>${r.name}</strong>: ${r.wind === null ? "anything above that" : `wind up to ${r.wind} mph and waves up to ${r.waves} feet`}</span></li>`).join("")}</ul>
      <p>The rating drops one step for fog, or for a chance of rain over ${rules.lower_one_step.rain_chance_over_percent} percent.</p></details>
    <p class="quiet weather-credit">${link("https://open-meteo.com/", "Weather data by Open-Meteo.com")}, licensed under ${link("https://creativecommons.org/licenses/by/4.0/", "CC BY 4.0")} and simplified into ratings here. Forecast models come from NOAA, ECMWF, Germany's DWD, Météo-France and other weather services, listed in <a href="#/about">About</a>.</p>`;
  const outlook = section.querySelector(".outlook");

  source.start((now) => {
    section.querySelectorAll(".places button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.id === now.place.id));
    if (now.kind !== "ok") { outlook.innerHTML = without(now); return; }
    const { days, best } = now;
    const calm = [best.wind === null ? "" : windWord(best.wind).toLowerCase(), best.waves === null ? "" : `${best.waves} ft waves`].filter(Boolean).join(" and ");
    const sentence = now.good ? `Best conditions: ${now.label}, ${calm}.`
      : `No day in this forecast is rated Good or better. The best of them is ${now.label}, rated ${best.name}, with ${calm}.`;
    outlook.innerHTML = `<p class="lead best-line">${esc(sentence)}</p>
      <ol class="days">${days.map((d) => {
    const top = open(d.halves).reduce((a, h) => better(h, a), null);
    return `<li class="day"><h3>${d.today ? "Today" : d.name}<small>${new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).format(new Date(`${d.date}T12:00:00Z`))}</small></h3>
        ${d.halves.map((h) => cell(h, h === top, h.part === best.part && d === best.day, now.good)).join("")}</li>`;
  }).join("")}</ol>
      <p class="quiet stamp">${now.stamp}</p>`;
  });

  function cell(h, top, best, good) {
    const title = `<h4>${h.part === "morning" ? "Morning" : "Afternoon"}</h4>`;
    if (h.over) return `<div class="half over">${title}<p>Past</p></div>`;
    if (h.step === null) return `<div class="half">${title}<p>Not enough data</p></div>`;
    return `<div class="half${top ? " better" : ""}${best ? " best-half" : ""}">${title}
      <p class="grade">${bars(h.step)}${h.name}</p><ul>${describe(h, rules).map((l) => `<li>${esc(l)}</li>`).join("")}</ul>${best ? `<p class="flag">${good ? "Best of the week" : "Best available"}</p>` : ""}</div>`;
  }

  section.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b?.dataset.id) source.choose(b.dataset.id);
    else if (b?.matches(".retry")) source.retry();
  });
  return source.stop;
}

/** What to say when there are no ratings to show. */
export function without({ kind, failed, busy, long }) {
  const retry = '<button type="button" class="button second retry">Try again</button>';
  if (kind === "none") return failed
    ? `<p class="lead">The forecast could not load. ${navigator.onLine ? "Open-Meteo may be busy." : `The ${DEVICE} is offline.`} The rest of the app still works.</p>${retry}`
    : '<p class="lead">Loading the forecast…</p>';
  if (kind === "old") return busy && !failed ? '<p class="lead">Updating the forecast…</p>'
    : `<p class="lead">The last forecast is from ${long}. That is more than a day old, so its ratings are hidden.</p><p>A new forecast will load when the ${DEVICE} is online.</p>${retry}`;
  return `<p class="lead">The forecast has no wind or wave values for this location right now.</p>${retry}`;
}

const kept = new Map();       // used when the browser will not store anything

/** Four rising bars, so a rating never depends on color or words alone. */
export function bars(step) {
  return `<svg class="bars" viewBox="0 0 26 20" aria-hidden="true">${[0, 1, 2, 3].map((i) => `<rect class="${i < 4 - step ? "on" : "off"}" x="${i * 7}" y="${15 - i * 5}" width="5" height="${5 + i * 5}" rx="1.5"/>`).join("")}</svg>`;
}
