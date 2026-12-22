// Saved sightings. They live in this device's own database and are never sent anywhere.
//
// Keeping entries safe through future updates:
//   - the database name never changes, and an upgrade only ever adds stores
//   - each entry carries its own format number in "v"; upgradeEntry() brings old ones up to date as they are read
//   - the service worker only touches caches, never this database
const DB = "whale-watcher-sightings";
const DB_VERSION = 1;
export const FORMAT = 1;
const KIND = "whale-watcher-sightings-backup";
const TEXT = { notes: 4000, name: 120, region: 160 };

let opening = null;
function open() {
  opening ||= new Promise((done, fail) => {
    const ask = indexedDB.open(DB, DB_VERSION);
    ask.onupgradeneeded = () => {
      const db = ask.result;
      if (!db.objectStoreNames.contains("sightings")) db.createObjectStore("sightings", { keyPath: "id" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
    };
    ask.onsuccess = () => {
      const db = ask.result;
      db.onversionchange = () => { db.close(); opening = null; };
      db.onclose = () => { opening = null; };
      done(db);
    };
    ask.onerror = () => fail(ask.error);
    ask.onblocked = () => fail(new Error("Another copy of the app is holding the saved sightings open."));
  });
  opening.catch(() => { opening = null; });
  return opening;
}

/** Run one transaction. It resolves only when everything is safely written. */
async function work(stores, mode, job) {
  const db = await open();
  return new Promise((done, fail) => {
    const tx = db.transaction(stores, mode, mode === "readwrite" ? { durability: "strict" } : undefined);
    let answer;
    tx.oncomplete = () => done(answer);
    tx.onerror = () => fail(tx.error);
    tx.onabort = () => fail(tx.error || new Error("The save was interrupted."));
    job(tx, (value) => { answer = value; });
  });
}

const upgradeEntry = (e) => e;      // format 1 is the first; later formats convert older entries here

export async function all() {
  const list = await work(["sightings"], "readonly", (tx, give) => {
    const ask = tx.objectStore("sightings").getAll();
    ask.onsuccess = () => give(ask.result);
  });
  return list.map(upgradeEntry).sort((a, b) => b.date.localeCompare(a.date) || b.created.localeCompare(a.created));
}

// Deleted entries leave a note of their id and when they went, so that receiving an old copy does not bring them back.
const GONE = "deleted";
export const deletions = () => work(["meta"], "readonly", (tx, give) => {
  const ask = tx.objectStore("meta").get(GONE);
  ask.onsuccess = () => give(ask.result?.value || {});
});
function changeGone(tx, change) {
  const meta = tx.objectStore("meta");
  const ask = meta.get(GONE);
  ask.onsuccess = () => {
    const gone = { ...ask.result?.value };
    if (change(gone)) meta.put({ key: GONE, value: gone });
  };
}
const forget = (tx, ids) => changeGone(tx, (gone) => ids.filter((id) => Object.hasOwn(gone, id) && delete gone[id]).length);

/** The time now, but always later than the last change, even if another device's clock runs ahead. */
export const stamp = (last) => new Date(Math.max(Date.now(), (Date.parse(last) || 0) + 1)).toISOString();

/** Save an entry. For a new one, returns how many have ever been added on this device. */
export function save(entry, { fresh = false } = {}) {
  return work(["sightings", "meta"], "readwrite", (tx, give) => {
    tx.objectStore("sightings").put(entry);
    forget(tx, [entry.id]);
    if (!fresh) return;
    const meta = tx.objectStore("meta");
    const ask = meta.get("added");
    ask.onsuccess = () => {
      const n = (ask.result?.value || 0) + 1;
      meta.put({ key: "added", value: n });
      give(n);
    };
  });
}

export const remove = (id) => work(["sightings", "meta"], "readwrite", (tx) => {
  const shelf = tx.objectStore("sightings");
  const ask = shelf.get(id);
  ask.onsuccess = () => {
    const time = stamp(ask.result?.updated);
    shelf.delete(id);
    changeGone(tx, (gone) => { gone[id] = time; return true; });
  };
});

/** Ask the browser not to clear these entries when space runs low. */
export async function keepSafe() {
  try { return (await navigator.storage?.persisted?.()) || (await navigator.storage?.persist?.()) || false; } catch { return false; }
}

export const newId = () => crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

// ---- backup files
/** "deleted" was added later. Copies of the app from before then ignore it, and files without it still work. */
export function backup(list, gone = {}) {
  return JSON.stringify({ kind: KIND, format: FORMAT, saved: new Date().toISOString(), count: list.length, sightings: list, deleted: Object.entries(gone).map(([id, time]) => ({ id, time })) }, null, 1);
}

const words = (v, most) => (typeof v === "string" ? v.replace(/\p{Cc}/gu, (c) => (c === "\n" ? c : " ")).trim().slice(0, most) : "");
const real = (date) => /^\d{4}-\d{2}-\d{2}$/.test(date) && +date.slice(0, 4) >= 1900 && new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) === date;
const moment = (v) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : new Date(0).toISOString());

/** A clean copy of an entry from a file, or null if it cannot be used. Only known fields are kept. */
export function tidy(raw, species, latest) {
  try {
    const { place } = raw;
    const id = words(raw.id, 64);
    if (!/^[\w-]{8,64}$/.test(id) || !(raw.species === "other" || species.includes(raw.species)) || !real(raw.date) || raw.date > latest) return null;
    const name = words(place?.name, TEXT.name);
    if (!name || !Number.isFinite(place.lat) || !Number.isFinite(place.lon) || Math.abs(place.lat) > 90 || Math.abs(place.lon) > 180) return null;
    const number = Number.isInteger(raw.number) && raw.number > 0 && raw.number <= 9999 ? raw.number : null;
    return { v: FORMAT, id, species: raw.species, date: raw.date, number, from: ["shore", "boat"].includes(raw.from) ? raw.from : "", notes: words(raw.notes, TEXT.notes),
      place: { name, region: words(place.region, TEXT.region), lat: place.lat, lon: place.lon, own: place.own === true }, created: moment(raw.created), updated: moment(raw.updated) };
  } catch { return null; }
}

const contents = (e) => JSON.stringify([e.species, e.date, e.place.name, e.place.region, e.number, e.from, e.notes]);

/** Open a file, or explain why it cannot be used. */
function read(text, species, latest) {
  let file;
  try { file = JSON.parse(text); } catch { throw new Error("This file is damaged or is not a backup from this app. Nothing was changed."); }
  if (file?.kind !== KIND || !Array.isArray(file.sightings)) throw new Error("This is not a sightings backup from this app. Nothing was changed.");
  if (!(file.format <= FORMAT)) throw new Error("This backup was made by a newer version of the app. Update the app, then try again. Nothing was changed.");
  const clean = file.sightings.map((e) => tidy(e, species, latest));
  const bad = clean.filter((e) => !e).length;
  if (bad && bad === clean.length) throw new Error("None of the entries in this file can be read. Nothing was changed.");
  const gone = (Array.isArray(file.deleted) ? file.deleted : []).filter((d) => typeof d?.id === "string" && /^[\w-]{8,64}$/.test(d.id) && typeof d.time === "string" && Date.parse(d.time) > 0)
    .map((d) => ({ id: d.id, time: moment(d.time) }));
  return { entries: clean.filter(Boolean), bad, gone };
}

/** Restore from backup: add the file's entries to the saved ones. Nothing already here is lost or doubled.
 *  This is a deliberate step back, so it also returns entries that were deleted since the backup was made. */
export async function restore(text, species, latest) {
  const { entries, bad } = read(text, species, latest);
  const [mine, gone] = await Promise.all([all(), deletions()]);
  const ids = new Map(mine.map((e) => [e.id, e]));
  const same = new Set(mine.map(contents));
  const put = [];
  let added = 0;
  let updated = 0;
  let known = 0;
  entries.forEach((e) => {
    const here = ids.get(e.id);
    if (here ? contents(here) === contents(e) || here.updated >= e.updated : same.has(contents(e))) { known++; return; }
    if (here) updated++; else added++;
    ids.set(e.id, e);
    same.add(contents(e));
    put.push(Object.hasOwn(gone, e.id) ? { ...e, updated: stamp(gone[e.id]) } : e);
  });
  if (put.length) await work(["sightings", "meta"], "readwrite", (tx) => { put.forEach((e) => tx.objectStore("sightings").put(e)); forget(tx, put.map((e) => e.id)); });
  return { added, updated, known, bad };
}

/** Receive sightings: match this log with another device's, entry by entry. For each one the newest change wins,
 *  whether that was an edit or a deletion. It is all one step, so a problem part way leaves everything as it was. */
export async function receive(text, species, latest) {
  const file = read(text, species, latest);
  return work(["sightings", "meta"], "readwrite", (tx, give) => {
    const shelf = tx.objectStore("sightings");
    const meta = tx.objectStore("meta");
    const list = shelf.getAll();
    const notes = meta.get(GONE);
    notes.onsuccess = () => {
      const ids = new Map(list.result.map((e) => [e.id, e]));
      const gone = Object.assign(Object.create(null), notes.result?.value);
      const told = { added: 0, updated: 0, removed: 0, known: 0, kept: 0, bad: file.bad };
      file.gone.forEach(({ id, time }) => {
        const here = ids.get(id);
        if (here && here.updated > time) return;                 // edited here after it was deleted there
        if (here) { shelf.delete(id); ids.delete(id); told.removed++; }
        if (!(gone[id] >= time)) gone[id] = time;
      });
      file.entries.forEach((e) => {
        const here = ids.get(e.id);
        if (gone[e.id] >= e.updated) { told.kept++; return; }
        if (here && here.updated >= e.updated) { told.known++; return; }
        if (here && contents(here) === contents(e)) told.known++; else if (here) told.updated++; else told.added++;
        ids.set(e.id, e);
        delete gone[e.id];
        shelf.put(e);
      });
      meta.put({ key: GONE, value: gone });
      give(told);
    };
  });
}
