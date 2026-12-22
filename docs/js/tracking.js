// Personal Tracking: a private record of sightings, kept on this device.
import { MONTHS, SHORT, count, esc, loadAll } from "./data.js";
import { FORMAT, all, backup, keepSafe, newId, remove, restore, save } from "./store.js";
import { pinMap } from "./pinmap.js";
import { shapeSVG } from "./shapes.js";

const OTHER = { name: "Other or not sure", color: "#b9ccd6", shape: "circle" };
const plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f\u02bb\u02bc'’.]/g, "").toLowerCase().trim();
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const longDay = (text) => { const [y, m, d] = text.split("-"); return `${MONTHS[m - 1]} ${+d}, ${y}`; };
const where = (p) => (p.region ? `${p.name}, ${p.region}` : p.name);

export async function render(page) {
  const [book, places, spots] = await loadAll("whales", "places", "destinations");
  const known = [...book.order, ...book.world];
  const whales = { ...book.whales, other: OTHER };
  // Local towns first, then the Global tab's destinations, then world cities by size.
  const cities = [...places.towns.map((p) => [...p, 0]), ...spots.places.map((d) => [d.name, d.country, d.lat, d.lon, 1]), ...places.cities.map((p) => [...p, 2])]
    .map(([name, region, lat, lon, tier]) => ({ name, region, lat, lon, tier, key: plain(name), wide: plain(`${name} ${region}`) }));

  let list = [];
  let editing = null;
  let picked = null;           // the place chosen in the form
  let picker = null;
  let filter = { species: "", year: "" };
  let gone = false;
  let undoTimer = 0;

  page.dataset.title = "Personal Tracking";
  page.innerHTML = `
    <div class="page-title"><h1>Personal tracking</h1><p>A record of your own whale sightings</p></div>
    <p class="saved" role="status" hidden></p>
    <button type="button" class="button add">Add a sighting</button>
    <section class="panel entry" hidden aria-labelledby="entry-title"><h2 id="entry-title">Add a sighting</h2>
      <form novalidate autocomplete="off">
        <div class="field"><label for="f-species">Species</label>
          <select id="f-species"><option value="">Choose a species</option>
            <optgroup label="Central California coast">${book.order.map((id) => `<option value="${id}">${esc(whales[id].name)}</option>`).join("")}</optgroup>
            <optgroup label="Elsewhere in the world">${book.world.map((id) => `<option value="${id}">${esc(whales[id].name)}</option>`).join("")}</optgroup>
            <option value="other">${OTHER.name}</option></select><p class="wrong" hidden></p></div>
        <div class="field"><label for="f-date">Date</label><input id="f-date" type="date" min="1900-01-01"><p class="wrong" hidden></p></div>
        <div class="field wide"><label for="f-city">City or place</label>
          <input id="f-city" type="text" role="combobox" aria-expanded="false" aria-controls="f-cities" placeholder="Search for a city or place" maxlength="100" autocapitalize="words" autocorrect="off" spellcheck="false" enterkeyhint="search">
          <p class="wrong" hidden></p><ul id="f-cities" class="found" aria-label="Matching places" hidden></ul>
          <div class="choose-map" hidden><p class="choose-words"></p><div class="choose-frame"></div></div></div>
        <div class="field"><label for="f-number">Number seen <span>(optional)</span></label><input id="f-number" type="text" inputmode="numeric" maxlength="4"><p class="wrong" hidden></p></div>
        <fieldset class="field"><legend>Seen from <span>(optional)</span></legend><div class="seen-from">
          <label><input type="radio" name="from" value="" checked><span>Not set</span></label><label><input type="radio" name="from" value="shore"><span>Shore</span></label><label><input type="radio" name="from" value="boat"><span>Boat</span></label></div></fieldset>
        <div class="field wide"><label for="f-notes">Notes <span>(optional)</span></label><textarea id="f-notes" rows="3" maxlength="4000"></textarea></div>
        <p class="form-wrong wide" role="alert" hidden></p>
        <div class="buttons wide"><button type="submit" class="button">Save sighting</button><button type="button" class="button second cancel">Cancel</button></div>
      </form></section>
    <div class="records" hidden>
      <section class="panel summary block"><h2>Summary</h2><dl class="tiles"></dl><h3>Sightings by month</h3><div class="by-month"></div></section>
      <section class="panel block"><h2>Map</h2><div class="track-map"></div><div class="tapped" role="status"></div></section>
      <section class="panel block"><h2>All sightings</h2>
        <div class="filters-row"><label>Species <select data-filter="species"></select></label><label>Year <select data-filter="year"></select></label></div>
        <p class="quiet shown"></p><ul class="entries"></ul></section>
    </div>
    <section class="panel block empty" hidden><h2>No sightings yet</h2><p>Entries appear here on a map, in a list by date and in a summary.</p></section>
    <section class="panel block safe"><h2>Backup</h2>
      <p>Your entries stay on this iPad, and deleting the app may erase them, so keep a backup somewhere else.</p>
      <div class="buttons"><button type="button" class="button do-backup">Back up my sightings</button><label class="button second"><input type="file" class="hidden-words do-restore" accept=".json,application/json,text/plain">Restore from backup</label></div>
      <p class="backup-words" role="status" hidden></p></section>
    <div class="toast" role="status" hidden></div>`;

  const $ = (q) => page.querySelector(q);
  const form = $("form");
  const [species, date, city, number, notes] = ["species", "date", "city", "number", "notes"].map((n) => $(`#f-${n}`));
  const found = $("#f-cities");
  const map = pinMap($(".track-map"), whales, { onTap: tapped });

  const say = (el, text) => { el.hidden = !text; el.textContent = text || ""; };
  const wrong = (field, text) => { say(field.closest(".field").querySelector(".wrong"), text); field.setAttribute("aria-invalid", !!text); return !text; };

  // ---- the form
  function openForm(entry = null) {
    editing = entry;
    form.reset();
    page.querySelectorAll(".wrong, .form-wrong").forEach((p) => say(p, ""));
    page.querySelectorAll("[aria-invalid]").forEach((f) => f.removeAttribute("aria-invalid"));
    $("#entry-title").textContent = entry ? "Edit sighting" : "Add a sighting";
    form.querySelector('[type="submit"]').textContent = entry ? "Save changes" : "Save sighting";
    date.max = localToday();
    date.value = entry?.date || localToday();
    species.value = entry?.species || "";
    number.value = entry?.number || "";
    notes.value = entry?.notes || "";
    form.elements.from.value = entry?.from || "";
    setPlace(entry?.place || null);
    $(".entry").hidden = false;
    $(".add").hidden = true;
    say($(".saved"), "");
  }
  function closeForm() {
    editing = null;
    setPlace(null);
    $(".entry").hidden = true;
    $(".add").hidden = false;
  }
  function setPlace(p) {
    picked = p;
    city.value = p ? where(p) : "";
    closeFound();
    picker?.stop();
    picker = null;
    $(".choose-map").hidden = true;
    $(".choose-frame").innerHTML = "";
    if (p) wrong(city, "");
  }
  function closeFound() { found.hidden = true; found.innerHTML = ""; city.setAttribute("aria-expanded", "false"); }

  function search(text) {
    const q = plain(text).replace(/,/g, "");
    if (!q) return cities.filter((c) => c.tier === 0);
    const rank = (c) => (c.key.startsWith(q) ? 0 : c.key.split(/[\s-]+/).some((x) => x.startsWith(q)) ? 1 : c.wide.replace(/,/g, "").includes(q) ? 2 : 9);
    return cities.map((c, i) => ({ c, i, r: rank(c) })).filter((x) => x.r < 9)
      .sort((a, b) => (a.r === 2) - (b.r === 2) || (a.c.tier === 0 ? 0 : 1) - (b.c.tier === 0 ? 0 : 1) || a.r - b.r || a.c.tier - b.c.tier || a.i - b.i).slice(0, 8).map((x) => x.c);
  }
  let hits = [];
  function look() {
    hits = search(city.value);
    const typed = city.value.trim();
    found.innerHTML = hits.map((c, i) => `<li><button type="button" data-hit="${i}"><strong>${esc(c.name)}</strong> <span>${esc(c.region)}</span></button></li>`).join("")
      + (typed ? `<li><button type="button" class="own"><strong>Use “${esc(typed)}”</strong> <span>and set it on a map</span></button></li>` : "");
    found.hidden = false;
    city.setAttribute("aria-expanded", "true");
  }
  function ownPlace(name) {
    setPlace(null);
    city.value = name;
    const hint = { coast: "Tap the map where you were, or choose World.", world: "Tap near the place to zoom in.", near: "Now tap the exact place." };
    $(".choose-map").hidden = false;
    $(".choose-words").textContent = hint.coast;
    picker = pinMap($(".choose-frame"), whales, { onPick(at, step) {
      if (!at) { $(".choose-words").textContent = hint[step]; return; }
      picked = { name, region: "", ...at, own: true };
      $(".choose-words").textContent = `“${name}” is set. Tap again to move it.`;
      wrong(city, "");
    } });
  }
  city.addEventListener("focus", () => { if (picker) return; if (!picked) look(); else city.select(); });
  city.addEventListener("input", () => {
    if (picker) { picker.stop(); picker = null; $(".choose-map").hidden = true; $(".choose-frame").innerHTML = ""; }
    picked = null;
    look();
  });
  city.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeFound();
    if (e.key === "Enter") { e.preventDefault(); if (!found.hidden && hits[0]) setPlace(toPlace(hits[0])); city.blur(); }
  });
  const toPlace = ({ name, region, lat, lon }) => ({ name, region, lat, lon, own: false });
  found.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.matches(".own")) ownPlace(city.value.trim()); else setPlace(toPlace(hits[+b.dataset.hit]));
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const latest = localToday();
    const n = number.value.trim();
    const checks = [
      [species, species.value ? "" : "Choose a species, or “Other or not sure”."],
      [date, !date.value ? "Enter a date." : date.value > latest ? "The date cannot be in the future." : date.value < "1900-01-01" ? "Check the year." : ""],
      [city, picked ? "" : picker ? "Tap the map to set this place." : city.value.trim() ? "Choose a place from the list, or set your own on a map." : "Enter a city or place."],
      [number, !n || (/^\d{1,4}$/.test(n) && +n > 0) ? "" : "Enter a whole number, or leave this empty."],
    ];
    const bad = checks.filter(([field, text]) => !wrong(field, text));
    if (bad.length) { bad[0][0].focus(); return; }
    const time = new Date().toISOString();
    const entry = { v: FORMAT, id: editing?.id || newId(), species: species.value, date: date.value, place: picked, number: n ? +n : null,
      from: form.elements.from.value, notes: notes.value.trim(), created: editing?.created || time, updated: time };
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    say($(".form-wrong"), "");
    try {
      const fresh = !editing;
      const added = await save(entry, { fresh });
      if (gone) return;
      const words = fresh ? "Sighting saved." : "Changes saved.";
      closeForm();
      await refresh();
      $(".saved").innerHTML = `<strong>${words}</strong> ${esc(whales[entry.species].name)}, ${esc(where(entry.place))}, ${longDay(entry.date)}.`
        + (fresh && added % 10 === 0 ? ` <span class="suggest">You have added ${added} sightings. This is a good time to make a backup. <button type="button" class="button second do-backup">Back up my sightings</button></span>` : "");
      $(".saved").hidden = false;
      scrollTo({ top: 0 });
      keepSafe();
    } catch (err) {
      console.warn("Save failed:", err);
      say($(".form-wrong"), `This sighting was not saved. ${err?.name === "QuotaExceededError" ? "The iPad is out of storage space." : "The iPad could not write to its storage."} Your entry is still in the form, so you can try again.`);
    } finally { button.disabled = false; }
  });

  // ---- what has been saved
  async function refresh() {
    try { list = await all(); } catch (err) {
      console.warn("Saved sightings could not be read:", err);
      const empty = $(".empty");
      empty.hidden = false;
      $(".records").hidden = true;
      empty.innerHTML = "<h2>Saved sightings could not be opened</h2><p>Nothing has been deleted. Close other copies of the app, then open it again. Private Browsing can also prevent saving.</p>";
      return;
    }
    if (gone) return;
    $(".records").hidden = !list.length;
    $(".empty").hidden = !!list.length || !$(".entry").hidden;
    $(".do-backup").disabled = !list.length;
    if (!list.length) return;
    summary();
    choices();
    entries();
    map.show(list, { choose: true });
    tapped([]);
  }

  function summary() {
    const kinds = new Set(list.map((s) => s.species).filter((s) => s !== "other"));
    const spotsSeen = new Set(list.map((s) => plain(where(s.place))));
    const tiles = [["Sightings", list.length], ["Species seen", `${kinds.size} of ${known.length}`], ["Places visited", spotsSeen.size], ["First sighting", longDay(list[list.length - 1].date)], ["Latest sighting", longDay(list[0].date)]];
    $(".tiles").innerHTML = tiles.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
    const months = SHORT.map((_, i) => list.filter((s) => +s.date.slice(5, 7) === i + 1).length);
    const most = Math.max(...months);
    $(".by-month").innerHTML = months.map((n, i) => `<div aria-label="${MONTHS[i]}: ${count(n, "sighting")}"><b>${n || ""}</b><i style="height:${n ? Math.max(6, (n / most) * 100) : 0}px"></i><span>${SHORT[i]}</span></div>`).join("");
  }
  function choices() {
    const kinds = [...known, "other"].filter((id) => list.some((s) => s.species === id));
    const years = [...new Set(list.map((s) => s.date.slice(0, 4)))].sort().reverse();
    if (filter.species && !kinds.includes(filter.species)) filter.species = "";
    if (filter.year && !years.includes(filter.year)) filter.year = "";
    $('[data-filter="species"]').innerHTML = `<option value="">All species</option>${kinds.map((id) => `<option value="${id}">${esc(whales[id].name)}</option>`).join("")}`;
    $('[data-filter="year"]').innerHTML = `<option value="">All years</option>${years.map((y) => `<option>${y}</option>`).join("")}`;
    page.querySelectorAll("[data-filter]").forEach((s) => { s.value = filter[s.dataset.filter]; });
  }
  const details = (s) => {
    const from = s.from ? `from ${s.from === "boat" ? "a boat" : "shore"}` : "";
    return s.number ? `${s.number.toLocaleString("en-US")} seen${from && ` ${from}`}` : from && `Seen ${from}`;
  };
  function entries() {
    const shown = list.filter((s) => (!filter.species || s.species === filter.species) && (!filter.year || s.date.startsWith(filter.year)));
    $(".shown").textContent = shown.length === list.length ? `${count(list.length, "sighting")}, newest first` : shown.length ? `${shown.length} of ${count(list.length, "sighting")}` : "No sightings match both filters.";
    $(".entries").innerHTML = shown.map((s) => `<li data-id="${esc(s.id)}">${shapeSVG(whales[s.species], 28)}
      <div><h3>${esc(whales[s.species].name)}</h3><p>${longDay(s.date)}</p><p>${esc(where(s.place))}</p>${details(s) ? `<p class="quiet">${details(s)}</p>` : ""}${s.notes ? `<p class="note">${esc(s.notes)}</p>` : ""}</div>
      <div class="entry-buttons"><button type="button" class="button second edit" aria-label="Edit ${esc(whales[s.species].name)}, ${longDay(s.date)}">Edit</button><button type="button" class="button second delete" aria-label="Delete ${esc(whales[s.species].name)}, ${longDay(s.date)}">Delete</button></div></li>`).join("");
  }
  function tapped(some) {
    $(".tapped").innerHTML = some.length ? `<ul>${[...some].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12).map((s) => `<li>${shapeSVG(whales[s.species], 22)}<span><strong>${esc(whales[s.species].name)}</strong>, ${esc(where(s.place))}, ${longDay(s.date)}</span></li>`).join("")}</ul>${some.length > 12 ? `<p class="quiet">And ${some.length - 12} more in the list below.</p>` : ""}` : '<p class="quiet">Tap a mark to see its sightings.</p>';
  }

  function toast(text, undo) {
    clearTimeout(undoTimer);
    const t = $(".toast");
    t.innerHTML = `<span>${esc(text)}</span>${undo ? '<button type="button" class="button">Undo</button>' : ""}`;
    t.hidden = false;
    if (undo) t.querySelector("button").onclick = async () => {
      try { await undo(); toast("Sighting restored."); } catch { toast("The sighting could not be restored."); }
    };
    undoTimer = setTimeout(() => { t.hidden = true; }, undo ? 12000 : 4000);
  }

  page.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) { if (!e.target.closest(".field.wide")) closeFound(); return; }
    const row = b.closest(".entries li");
    if (b.matches(".add")) { openForm(); $(".empty").hidden = true; species.focus({ preventScroll: true }); }
    else if (b.matches(".cancel")) { closeForm(); $(".empty").hidden = !!list.length; }
    else if (b.matches(".edit")) { openForm(list.find((s) => s.id === row.dataset.id)); scrollTo({ top: 0 }); }
    else if (b.matches(".delete")) {
      entries();                                 // closes any other question that is open
      const again = $(`.entries li[data-id="${CSS.escape(row.dataset.id)}"] .entry-buttons`);
      again.classList.add("asking");
      again.innerHTML = '<p>Delete this sighting?</p><button type="button" class="button yes">Delete</button><button type="button" class="button second no">Keep</button>';
      again.querySelector(".no").focus({ preventScroll: true });
    } else if (b.matches(".no")) entries();
    else if (b.matches(".yes")) {
      const entry = list.find((s) => s.id === row.dataset.id);
      try {
        await remove(entry.id);
        if (editing?.id === entry.id) closeForm();
        await refresh();
        toast("Sighting deleted.", async () => { await save(entry); await refresh(); });
      } catch { toast("The sighting could not be deleted."); }
    } else if (b.matches(".do-backup")) share();
  });
  page.addEventListener("change", (e) => {
    const f = e.target.dataset?.filter;
    if (f) { filter = { ...filter, [f]: e.target.value }; entries(); }
  });

  // ---- backup files
  async function share() {
    const told = $(".backup-words");
    const name = `whale-sightings-${localToday()}.json`;
    const text = backup(list);
    const done = `Backup made with ${count(list.length, "sighting")}.`;
    const file = ["application/json", "text/plain"].map((type) => new File([text], name, { type })).find((f) => { try { return navigator.canShare?.({ files: [f] }); } catch { return false; } });
    if (file) {
      try { await navigator.share({ files: [file], title: "Whale sightings backup" }); say(told, done); return; }
      catch (err) { if (err?.name === "AbortError") { say(told, "The backup was not saved, because the share sheet was closed."); return; } }
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    say(told, `${done} It was saved to Downloads as ${name}.`);
  }
  $(".do-restore").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const told = $(".backup-words");
    try {
      if (file.size > 20e6) throw new Error("This file is too large to be a sightings backup. Nothing was changed.");
      const r = await restore(await file.text(), known, localToday());
      await refresh();
      const parts = [`${count(r.added, "sighting")} added.`];
      if (r.updated) parts.push(`${r.updated} updated.`);
      if (r.known) parts.push(`${r.known} already here.`);
      if (r.bad) parts.push(`${count(r.bad, "entry", "entries")} could not be read and ${r.bad === 1 ? "was" : "were"} skipped.`);
      say(told, parts.join(" "));
      if (r.added) keepSafe();
    } catch (err) {
      console.info("Restore:", err);
      say(told, /Nothing was changed/.test(err?.message) ? err.message : "The backup could not be restored. Your saved sightings have not been changed.");
    }
  });

  await refresh();
  page.inspect = () => ({ map: map.inspect(), picker: picker?.inspect() });
  return () => { gone = true; clearTimeout(undoTimer); map.stop(); picker?.stop(); };
}
