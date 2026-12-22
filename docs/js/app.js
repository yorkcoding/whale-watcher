// Navigation and the parts of the page every screen shares.
import { today } from "./data.js";
import { DEVICE, full, phone } from "./device.js";

const view = document.getElementById("view");
const root = document.documentElement;
const screens = {
  week: () => import("./week.js"),
  map: () => import("./map.js"),
  global: () => import("./global.js"),
  whales: () => import("./whales.js"),
  tracking: () => import("./tracking.js"),
  about: () => import("./about.js"),
};
// Phones have two screens of their own for This Week and logging, and two more behind the More tab.
if (phone) {
  const { week, tracking } = screens;
  Object.assign(screens, {
    week: () => (full() ? week() : import("./phoneweek.js")),
    log: () => (full() ? tracking() : import("./log.js")),
    more: () => import("./more.js"),
    send: () => import("./send.js"),
  });
  const icon = (paths) => `<svg viewBox="0 0 32 32" aria-hidden="true">${paths}</svg>`;
  const nav = document.querySelector(".tabs");
  nav.innerHTML = `<a href="#/week" data-tab="week">${nav.querySelector("svg").outerHTML}<span>This Week</span></a>
    <a href="#/log" data-tab="log">${icon('<circle cx="16" cy="16" r="12.500"/><path d="M16 10v12M10 16h12"/>')}<span>Log</span></a>
    <a href="#/more" data-tab="more">${icon('<path d="M5 9h22M5 16h22M5 23h22"/>')}<span>More</span></a>`;
  nav.classList.add("three");
}
/** The tab a screen belongs to. */
const tabFor = (name) => (!phone || ["week", "log"].includes(name) ? name : name === "tracking" && full() ? "log" : "more");

let leave = null;            // tidies up the screen being left
let visit = 0;               // ignores a slow screen if another was opened since
let fresh = true;            // true for a tapped link, false for the back button
let shownDay = "";
let current = "";
const scrolls = new Map();

history.scrollRestoration = "manual";

function route() {
  const [path, query] = location.hash.replace(/^#\/?/, "").split("?");
  const [name, id] = path.split("/");
  return { name: screens[name] ? name : "week", id, query: new URLSearchParams(query) };
}

async function show() {
  const mine = ++visit;
  const { name, id, query } = route();
  if (current) scrolls.set(current, scrollY);
  const here = location.hash || "#/week";
  leave?.();
  leave = null;
  root.dataset.screen = name;
  document.querySelectorAll(".tabs a").forEach((a) => {
    if (a.dataset.tab === tabFor(name)) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  try {
    const screen = await screens[name]();
    if (mine !== visit) return;
    const page = document.createElement("div");
    page.className = `screen screen-${name}`;
    const done = await screen.render(page, { id, query });
    if (mine !== visit) { done?.(); return; }
    view.replaceChildren(page);
    leave = done || page.leave || null;
    page.dispatchEvent(new CustomEvent("shown"));
    document.title = page.dataset.title ? `${page.dataset.title} · Whale Watcher` : "Whale Watcher";
  } catch (err) {
    if (mine !== visit) return;
    console.warn("Screen could not load:", err);
    view.innerHTML = `<div class="screen"><section class="panel sorry"><h1>This page could not load</h1>
      <p>Check that the ${DEVICE} is online, then try again.</p>
      <button class="button" type="button" id="again">Try again</button></section></div>`;
    document.getElementById("again").onclick = () => show();
  }
  scrollTo(0, fresh ? 0 : scrolls.get(here) || 0);
  if (current) view.focus({ preventScroll: true });
  current = here;
  fresh = false;
  shownDay = JSON.stringify(today());
}

addEventListener("click", (e) => {
  const a = e.target.closest?.('a[href^="#"]');
  if (!a) return;
  if (a.getAttribute("href") === location.hash) scrollTo({ top: 0 });
  else fresh = true;
});
addEventListener("hashchange", show);

// A photo that fails leaves its frame, with a short note in it.
addEventListener("error", (e) => {
  const img = e.target;
  if (img?.tagName !== "IMG") return;
  if (img.closest("#opening")) { img.remove(); return; }
  if (!img.classList.contains("photo")) return;
  const note = document.createElement("p");
  note.className = "photo-missing";
  note.textContent = `This photo could not load. It will appear when the ${DEVICE} is online.`;
  img.replaceWith(note);
}, true);

// The home screen app can stay open for days, so refresh when a new day begins.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  if (shownDay && shownDay !== JSON.stringify(today())) show();
  navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
});

const opening = document.getElementById("opening");
const skip = () => opening.classList.add("skip");
opening.addEventListener("click", skip);
opening.addEventListener("keydown", (e) => { if (["Enter", " ", "Escape"].includes(e.key)) skip(); });
opening.addEventListener("animationend", (e) => { if (e.target === opening) opening.remove(); });
if (root.classList.contains("opened")) opening.remove();

show();

if ("serviceWorker" in navigator) {
  addEventListener("load", () => navigator.serviceWorker.register("sw.js", { scope: "./", updateViaCache: "none" })
    .catch((err) => console.warn("Offline copy not available:", err)));
}
