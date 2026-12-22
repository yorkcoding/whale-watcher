// Personal Tracking: a private record of sightings, kept on this device. On phones it is called My Sightings.
import { MONTHS, SHORT, count, esc, loadAll } from "./data.js";
import { FORMAT, all, deletions, keepSafe, newId, remove, restore, save, stamp } from "./store.js";
import { DEVICE, full, phone } from "./device.js";
import { cityField, cityHTML } from "./cityfield.js";
import { OTHER, listPlaces, localToday, longDay, plain, where } from "./sightings.js";
import { sendPanel, shareFile } from "./send.js";
import { pinMap } from "./pinmap.js";
import { shapeSVG } from "./shapes.js";

export async function render(page) {
  const [book, places, spots] = await loadAll("whales", "places", "destinations");
  const known = [...book.order, ...book.world];
  const whales = { ...book.whales, other: OTHER };
  const cities = listPlaces(places, spots);
  const simple = phone && !full();        // phones add sightings on the Log tab

  let list = [];
  let deleted = {};
  let editing = null;
  let filter = { species: "", year: "" };
  let gone = false;
  let undoTimer = 0;

  page.dataset.title = simple ? "My Sightings" : "Personal Tracking";
  page.innerHTML = `
    <div class="page-title"><h1>${simple ? "My sightings" : "Personal tracking"}</h1><p>A record of your own whale sightings</p></div>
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
          ${cityHTML}</div>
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
      <p>Your entries stay on this ${DEVICE}, and deleting the app may erase them, so keep a backup somewhere else.</p>
      <div class="buttons"><button type="button" class="button do-backup">Back up my sightings</button><label class="button second"><input type="file" class="hidden-words do-restore" accept=".json,application/json,text/plain">Restore from backup</label></div>
      <p class="backup-words" role="status" hidden></p></section>
    <section class="panel block move"></section>
    <div class="toast" role="status" hidden></div>`;

  const $ = (q) => page.querySelector(q);
  const form = $("form");
  const [species, date, number, notes] = ["species", "date", "number", "notes"].map((n) => $(`#f-${n}`));
  const place = cityField($("#f-city").closest(".field"), { cities, whales, onPick: (p) => { if (p) wrong(city, ""); } });
  const city = place.input;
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
    place.set(entry?.place || null);
    $(".entry").hidden = false;
    $(".add").hidden = true;
    say($(".saved"), "");
  }
  function closeForm() {
    editing = null;
    place.set(null);
    $(".entry").hidden = true;
    $(".add").hidden = false;
  }
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const latest = localToday();
    const n = number.value.trim();
    const checks = [
      [species, species.value ? "" : "Choose a species, or “Other or not sure”."],
      [date, !date.value ? "Enter a date." : date.value > latest ? "The date cannot be in the future." : date.value < "1900-01-01" ? "Check the year." : ""],
      [city, place.missing()],
      [number, !n || (/^\d{1,4}$/.test(n) && +n > 0) ? "" : "Enter a whole number, or leave this empty."],
    ];
    const bad = checks.filter(([field, text]) => !wrong(field, text));
    if (bad.length) { bad[0][0].focus(); return; }
    const time = stamp(editing?.updated);
    const entry = { v: FORMAT, id: editing?.id || newId(), species: species.value, date: date.value, place: place.place, number: n ? +n : null,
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
      say($(".form-wrong"), `This sighting was not saved. ${err?.name === "QuotaExceededError" ? `The ${DEVICE} is out of storage space.` : `The ${DEVICE} could not write to its storage.`} Your entry is still in the form, so you can try again.`);
    } finally { button.disabled = false; }
  });

  // ---- what has been saved
  async function refresh() {
    try { [list, deleted] = await Promise.all([all(), deletions()]); } catch (err) {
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
    move.show(list, deleted);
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
    $(".by-month").innerHTML = months.map((n, i) => `<div aria-label="${MONTHS[i]}: ${count(n, "sighting")}"><b>${n || ""}</b><i style="height:${n ? Math.max(6, (n / most) * 100) : 0}px"></i><span>${phone ? SHORT[i][0] : SHORT[i]}</span></div>`).join("");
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
    if (!b) { if (!e.target.closest(".field.wide")) place.closeFound(); return; }
    const row = b.closest(".entries li");
    if (b.matches(".add") && simple) location.hash = "#/log";
    else if (b.matches(".add")) { openForm(); $(".empty").hidden = true; species.focus({ preventScroll: true }); }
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
        toast("Sighting deleted.", async () => { await save({ ...entry, updated: stamp(entry.updated) }); await refresh(); });
      } catch { toast("The sighting could not be deleted."); }
    } else if (b.matches(".do-backup")) share();
  });
  page.addEventListener("change", (e) => {
    const f = e.target.dataset?.filter;
    if (f) { filter = { ...filter, [f]: e.target.value }; entries(); }
  });

  // ---- backup files
  async function share() {
    const words = await shareFile(list, deleted, { done: `Backup made with ${count(list.length, "sighting")}.`, closed: "The backup was not saved, because the share sheet was closed." });
    say($(".backup-words"), words);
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

  const move = sendPanel($(".move"), { species: known, onReceived: refresh });
  await refresh();
  page.inspect = () => ({ map: map.inspect(), picker: place.inspect() });
  return () => { gone = true; clearTimeout(undoTimer); map.stop(); place.stop(); };
}
