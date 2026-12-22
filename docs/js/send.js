// Moving sightings between devices, as a file. Used by Personal Tracking, and as a screen of its own on phones.
import { count, load } from "./data.js";
import { all, backup, deletions, keepSafe, receive } from "./store.js";
import { DEVICE } from "./device.js";
import { localToday } from "./sightings.js";

/** Hand a backup file to the share sheet, or download it. Returns what happened, in words. */
export async function shareFile(list, gone, { done, closed, title = "Whale sightings backup" }) {
  const name = `whale-sightings-${localToday()}.json`;
  const text = backup(list, gone);
  const file = ["application/json", "text/plain"].map((type) => new File([text], name, { type })).find((f) => { try { return navigator.canShare?.({ files: [f] }); } catch { return false; } });
  if (file) {
    try { await navigator.share({ files: [file], title }); return done; }
    catch (err) { if (err?.name === "AbortError") return closed; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return `${done} It was saved to Downloads as ${name}.`;
}

/** "4 added, 1 updated, 12 already here." */
export function tally({ added, updated, removed, known, kept, bad }) {
  const parts = [`${added} added`, updated && `${updated} updated`, removed && `${removed} removed`, `${known} already here`].filter(Boolean);
  return `${parts.join(", ")}.${kept ? ` ${count(kept, "sighting")} deleted earlier on this ${DEVICE} ${kept === 1 ? "was" : "were"} left out.` : ""}`
    + `${bad ? ` ${count(bad, "entry", "entries")} could not be read and ${bad === 1 ? "was" : "were"} skipped.` : ""}`;
}

export function sendPanel(section, { species, onReceived, title = "Move sightings between devices" }) {
  let list = [];
  let gone = {};
  section.innerHTML = `<h2>${title}</h2>
    <p>Each device keeps its own log until you send its sightings across.</p>
    <ol class="steps">
      <li>On this ${DEVICE}, tap <strong>Send to my other device</strong>. Choose AirDrop, Messages or Save to Files.</li>
      <li>On the other device, save the file to Files.</li>
      <li>Open Whale Watcher there. On an iPad, go to Personal Tracking. On an iPhone, tap More, then Send to my other device.</li>
      <li>Tap <strong>Receive sightings</strong> and choose the file, named “whale-sightings” with the date.</li>
      <li>To make both logs match, do the same in the other direction.</li>
    </ol>
    <div class="buttons"><button type="button" class="button do-send">Send to my other device</button><label class="button second"><input type="file" class="hidden-words do-receive" accept=".json,application/json,text/plain">Receive sightings</label></div>
    <p class="move-words" role="status" hidden></p>`;
  const send = section.querySelector(".do-send");
  send.disabled = true;
  const told = section.querySelector(".move-words");
  const say = (text) => { told.hidden = !text; told.textContent = text; if (text) told.scrollIntoView({ block: "nearest" }); };

  send.addEventListener("click", async () => {
    say(await shareFile(list, gone, { title: "Whale sightings", done: `${count(list.length, "sighting")} ready for your other device.`, closed: "Nothing was sent, because the share sheet was closed." }));
  });
  section.querySelector(".do-receive").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      if (file.size > 20e6) throw new Error("This file is too large to be a sightings backup. Nothing was changed.");
      // A sighting made today just across the date line can look like tomorrow's.
      const latest = new Date(Date.parse(`${localToday()}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);
      const result = await receive(await file.text(), species, latest);
      await onReceived();
      say(tally(result));
      if (result.added) keepSafe();
    } catch (err) {
      console.info("Receive:", err);
      say(/Nothing was changed/.test(err?.message) ? err.message : "The sightings could not be received. Your saved sightings have not been changed.");
    }
  });
  return { show(entries, deleted) { list = entries; gone = deleted; send.disabled = !list.length && !Object.keys(gone).length; } };
}

export async function render(page) {
  const book = await load("whales");
  page.dataset.title = "Send to my other device";
  page.innerHTML = `<div class="page-title"><h1>Send to my other device</h1><p class="here"></p></div><section class="panel move"></section>`;
  const panel = sendPanel(page.querySelector(".move"), { species: [...book.order, ...book.world], onReceived: refresh, title: "How it works" });
  async function refresh() {
    const [list, gone] = await Promise.all([all(), deletions()]);
    page.querySelector(".here").textContent = list.length ? `${count(list.length, "sighting")} on this ${DEVICE}` : `No sightings on this ${DEVICE} yet`;
    panel.show(list, gone);
  }
  await refresh();
}
