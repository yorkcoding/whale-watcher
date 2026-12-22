// Log: add a sighting on a phone, quickly and with one hand.
import { count, esc, loadAll, photo, rankSpecies, today } from "./data.js";
import { FORMAT, all, keepSafe, newId, remove, save, stamp } from "./store.js";
import { DEVICE, watchKeyboard } from "./device.js";
import { cityField, cityHTML } from "./cityfield.js";
import { OTHER, listPlaces, localToday, longDay, nearest, toPlace, where } from "./sightings.js";

// An unfinished entry is written down at every change, so it is still there if the app closes.
const KEPT = "unfinished-sighting";
const draftBox = {
  get() { try { return JSON.parse(localStorage.getItem(KEPT)); } catch { return null; } },
  set(d) { try { localStorage.setItem(KEPT, JSON.stringify(d)); } catch { /* the form still works */ } },
  clear() { try { localStorage.removeItem(KEPT); } catch { /* nothing was kept */ } },
};
const short = (whale) => whale.name.replace(/ whale$/, "");

export async function render(page) {
  const [book, places, spots, seasons, monthly, credits] = await loadAll("whales", "places", "destinations", "seasons", "monthly", "credits");
  const whales = { ...book.whales, other: OTHER };
  const cities = listPlaces(places, spots);
  const likely = rankSpecies(book, seasons, monthly, today().month);
  let list = await all().catch((err) => { console.warn("Saved sightings could not be read:", err); return []; });
  let id = newId();
  let gone = false;
  let last = null;                 // the sighting just saved, for Undo

  const choice = (s) => `<label class="whale"><input type="radio" name="species" value="${s}">
      <span class="whale-pic">${photo(credits.photos.find((p) => p.id === s), { small: true, eager: true })}</span><span class="whale-name">${esc(short(whales[s]))}</span></label>`;

  page.dataset.title = "Log a sighting";
  page.innerHTML = `
    <div class="log-page">
    <div class="quick-head"><h1>Log a sighting</h1></div>
    <p class="kept" role="status" hidden><span>Your unfinished entry is still here.</span><button type="button" class="start-over">Start over</button></p>
    <form id="log" class="log" novalidate autocomplete="off">
      <fieldset class="log-part log-species"><legend>Species</legend><p class="wrong" hidden></p>
        <div class="whale-grid">${likely.map(choice).join("")}</div>
        <div class="whale-grid others" id="others" hidden>${book.world.map(choice).join("")}</div>
        <div class="log-two"><button type="button" class="more-species" aria-expanded="false" aria-controls="others">More species</button>
          <label class="not-sure"><input type="radio" name="species" value="other"><span>Not sure</span></label></div></fieldset>
      <div class="log-side">
      <div class="log-part log-place"><label class="log-label" for="f-city">City or place</label>
        <div class="recent" role="group" aria-label="Recent places" hidden></div>
        <div class="field">${cityHTML}</div>
        <button type="button" class="use-location"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6.5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>Use my location</button>
        <div class="near" role="status" hidden></div></div>
      <div class="log-part log-date field"><label class="log-label" for="f-date">Date</label><input id="f-date" type="date" min="1900-01-01"><p class="wrong" hidden></p></div>
      <details class="log-part log-more"><summary>Add details<svg class="more-mark" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7"/></svg></summary>
        <div class="field"><label class="log-label" for="f-number">Number seen</label><input id="f-number" type="text" inputmode="numeric" maxlength="4"><p class="wrong" hidden></p></div>
        <fieldset class="field"><legend>Seen from</legend><div class="seen-from">
          <label><input type="radio" name="from" value="" checked><span>Not set</span></label><label><input type="radio" name="from" value="shore"><span>Shore</span></label><label><input type="radio" name="from" value="boat"><span>Boat</span></label></div></fieldset>
        <div class="field"><label class="log-label" for="f-notes">Notes</label><textarea id="f-notes" rows="3" maxlength="4000"></textarea></div></details>
      </div>
    </form>
    <section class="log-done" hidden tabindex="-1" aria-live="polite"></section>
    </div>
    <div class="save-bar"><p class="form-wrong" role="alert" hidden></p>
      <button type="submit" form="log" class="save-now">Save sighting</button>
      <div class="after-save" hidden><button type="button" class="undo">Undo</button><button type="button" class="another">Add another</button></div></div>`;

  const $ = (q) => page.querySelector(q);
  const form = $("#log");
  const [date, number, notes] = ["date", "number", "notes"].map((n) => $(`#f-${n}`));
  const say = (el, text) => { el.hidden = !text; el.textContent = text || ""; };
  const place = cityField($(".log-place .field"), { cities, whales, recent: () => recent(5), onPick(p) {
    if (p) { say($(".log-place .wrong"), ""); near(""); if (document.activeElement === place?.input) place.input.blur(); }
    marks();
    keep();
  } });
  const picked = () => form.elements.species.value;

  /** Places used before on this device, latest first. */
  function recent(most) {
    const found = new Map();
    [...list].sort((a, b) => b.created.localeCompare(a.created)).forEach((s) => { if (!found.has(where(s.place))) found.set(where(s.place), toPlace(s.place)); });
    return [...found.values()].slice(0, most);
  }
  let chips = [];
  function marks() {
    const here = place?.place;
    $(".recent").querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", !!here && where(chips[i]) === where(here)));
    $(".log-place").classList.toggle("set", !!here);
  }
  function drawRecent() {
    chips = recent(3);
    $(".recent").hidden = !chips.length;
    $(".recent").innerHTML = chips.map((p, i) => `<button type="button" data-recent="${i}">${esc(p.name)}</button>`).join("");
    marks();
  }

  // ---- the unfinished entry
  const now = () => ({ id, species: picked(), place: place.place, typed: place.place ? "" : place.input.value, date: date.value, number: number.value, from: form.elements.from.value, notes: notes.value });
  function keep() {
    if (!place || gone || last) return;
    const d = now();
    if (d.species || d.place || d.typed || d.number || d.from || d.notes || (d.date && d.date !== localToday())) draftBox.set(d);
    else draftBox.clear();
  }
  function fill(d) {
    form.reset();
    id = d?.id || newId();
    date.max = localToday();
    date.value = d?.date || localToday();
    number.value = d?.number || "";
    notes.value = d?.notes || "";
    form.elements.from.value = d?.from || "";
    form.elements.species.value = d?.species || "";
    showMore(book.world.includes(d?.species));
    $(".log-more").open = !!(d?.number || d?.from || d?.notes);
    place.set(d?.place || null);
    if (d?.typed) place.input.value = d.typed;
    page.querySelectorAll(".wrong, .form-wrong").forEach((p) => say(p, ""));
    near("");
    keep();
  }
  function showMore(on) {
    $(".others").hidden = !on;
    $(".more-species").setAttribute("aria-expanded", on);
    $(".more-species").textContent = on ? "Fewer species" : "More species";
  }

  // ---- location: only when asked for, and only to find the nearest listed place. The position itself is not kept.
  let offer = null;
  function near(text, found = null) {
    const box = $(".near");
    offer = found;
    box.hidden = !text;
    box.innerHTML = text ? `<p>${esc(text)}</p>${found ? `<button type="button" class="take">Use ${esc(found.name)}</button>` : ""}` : "";
  }
  function locate() {
    const button = $(".use-location");
    if (!navigator.geolocation) { near("Location is not available here. Search for the place instead."); return; }
    button.disabled = true;
    near("Finding the nearest place…");
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      button.disabled = false;
      if (gone) return;
      const { place: found, miles } = nearest(cities, coords.latitude, coords.longitude);
      near(`Nearest listed place: ${where(found)}, ${miles < 1 ? "less than a mile" : `about ${count(Math.round(miles), "mile")}`} away.`, toPlace(found));
    }, (err) => {
      button.disabled = false;
      if (gone) return;
      near(err.code === 1 ? `Location is not allowed for this app. You can change that in the ${DEVICE}’s Settings, or search for the place instead.`
        : "Your location could not be found. Search for the place instead.");
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 300000 });
  }

  // ---- saving
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const n = number.value.trim();
    const checks = [
      [$(".log-species"), picked() ? "" : "Choose a species, or “Not sure”."],
      [$(".log-place"), place.missing()],
      [$(".log-date"), !date.value ? "Enter a date." : date.value > localToday() ? "The date cannot be in the future." : date.value < "1900-01-01" ? "Check the year." : ""],
      [number.closest(".field"), !n || (/^\d{1,4}$/.test(n) && +n > 0) ? "" : "Enter a whole number, or leave this empty."],
    ];
    checks.forEach(([part, text]) => say(part.querySelector(".wrong"), text));
    const bad = checks.find(([, text]) => text);
    say($(".form-wrong"), bad ? bad[1] : "");
    if (bad) {
      if (bad[0].closest(".log-more")) $(".log-more").open = true;
      document.activeElement?.blur?.();
      bad[0].scrollIntoView({ block: "start" });
      return;
    }
    const time = stamp();
    const entry = { v: FORMAT, id, species: picked(), date: date.value, place: place.place, number: n ? +n : null, from: form.elements.from.value, notes: notes.value.trim(), created: time, updated: time };
    const button = $(".save-now");
    if (button.disabled) return;
    button.disabled = true;
    try {
      const added = await save(entry, { fresh: true });
      draftBox.clear();
      keepSafe();
      if (gone) return;
      last = entry;
      list = [entry, ...list];
      document.activeElement?.blur?.();
      finished(added);
    } catch (err) {
      console.warn("Save failed:", err);
      say($(".form-wrong"), `Not saved. The ${DEVICE} ${err?.name === "QuotaExceededError" ? "is out of storage space" : "could not write to its storage"}. Your entry is still here, so you can try again.`);
    } finally { button.disabled = false; }
  });

  function finished(added) {
    const pic = credits.photos.find((p) => p.id === last.species);
    $(".log-done").innerHTML = `${pic ? `<div class="done-pic">${photo(pic, { small: true, eager: true })}</div>` : ""}
      <h2><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.500 12.500l5 5 10-11"/></svg>Sighting saved</h2>
      <p><strong>${esc(whales[last.species].name)}</strong></p><p>${esc(where(last.place))}</p><p>${longDay(last.date)}</p>
      ${added % 10 === 0 ? `<p class="suggest">You have added ${added} sightings. This is a good time to <a href="#/tracking">make a backup</a>.</p>` : ""}
      <a class="see-all" href="#/tracking">See my sightings</a>`;
    stage(true);
    $(".log-done").focus({ preventScroll: true });
  }
  function stage(done) {
    form.hidden = done;
    $(".quick-head").hidden = done;
    if (done) $(".kept").hidden = true;
    $(".log-done").hidden = !done;
    $(".save-now").hidden = done;
    $(".after-save").hidden = !done;
    say($(".form-wrong"), "");
    scrollTo(0, 0);
  }

  page.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) { if (!e.target.closest(".log-place .field")) place.closeFound(); return; }
    if (b.matches(".more-species")) showMore($(".others").hidden);
    else if (b.dataset.recent) { const p = chips[+b.dataset.recent]; place.set(place.place && where(place.place) === where(p) ? null : p); }
    else if (b.matches(".use-location")) { place.closeFound(); locate(); }
    else if (b.matches(".take")) place.set(offer);
    else if (b.matches(".start-over")) { draftBox.clear(); $(".kept").hidden = true; fill(null); scrollTo(0, 0); }
    else if (b.matches(".another")) { last = null; fill(null); drawRecent(); stage(false); }
    else if (b.matches(".undo")) {
      const entry = last;
      b.disabled = true;
      try {
        await remove(entry.id);
        if (gone) return;
        last = null;
        list = list.filter((s) => s.id !== entry.id);
        fill({ ...entry, id: null, number: entry.number || "" });
        drawRecent();
        stage(false);
        say($(".kept span"), "The sighting was removed. Your entry is back in the form.");
        $(".kept").hidden = false;
      } catch { say($(".form-wrong"), "The sighting could not be removed. It is still saved."); }
      finally { b.disabled = false; }
    }
  });
  page.addEventListener("input", keep);
  page.addEventListener("change", (e) => {
    if (e.target.name === "species") { say($(".log-species .wrong"), ""); }
    if (e.target.name === "species" || e.target === date) say($(".form-wrong"), "");
    keep();
  });

  // Bring the box being typed in into the space the keyboard leaves.
  const room = (up) => {
    const box = document.activeElement;
    if (!up || !box?.matches?.("input, textarea") || !page.contains(box) || box.type === "radio") return;
    const { offsetTop, height } = visualViewport;
    const r = box.getBoundingClientRect();
    const floor = offsetTop + height - $(".save-bar").offsetHeight - 8;
    if (box === place.input) { if (r.top > offsetTop + 70 || r.top < offsetTop) scrollBy(0, r.top - offsetTop - 14); }       // leaves room for the list below it
    else if (r.bottom > floor) scrollBy(0, r.bottom - floor);
    else if (r.top < offsetTop) scrollBy(0, r.top - offsetTop - 14);
  };
  let was = false;
  const stopKeyboard = watchKeyboard((up) => { if (up && !was) requestAnimationFrame(() => room(true)); was = up; });
  const focused = () => { if (was) requestAnimationFrame(() => room(true)); };
  page.addEventListener("focusin", focused);

  const kept = draftBox.get();
  const unfinished = kept && !list.some((s) => s.id === kept.id) ? kept : null;     // saved just before the app closed: nothing left to finish
  if (kept && !unfinished) draftBox.clear();
  drawRecent();
  fill(unfinished);
  $(".kept").hidden = !unfinished;
  page.inspect = () => ({ picker: place.inspect() });
  return () => { gone = true; stopKeyboard(); place.stop(); };
}
