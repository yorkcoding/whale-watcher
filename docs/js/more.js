// More: the rest of the app, on a phone.
import { DEVICE, full, setFull } from "./device.js";

const ICONS = {
  tracking: '<path d="M7 4.500h13.500L25 9v18.500H7z"/><path d="M11.500 11h6M11.500 16.500h9M11.500 22h4"/>',
  map: '<path d="M16 29s9-9.200 9-16a9 9 0 1 0-18 0c0 6.800 9 16 9 16z"/><circle cx="16" cy="13" r="3"/>',
  global: '<circle cx="16" cy="16" r="12.500"/><path d="M3.500 16h25M16 3.500c-8 7.500-8 17.500 0 25M16 3.500c8 7.500 8 17.500 0 25"/>',
  whales: '<path d="M16 28c-.9-5-1.700-7.300-3.900-9.600C9.500 15.700 4.500 15.300 1.800 10.100c3.300 1 5.600.1 8.400 1.400 2.600 1.200 4.600 2.500 5.800 4.300 1.200-1.800 3.200-3.100 5.800-4.300 2.800-1.300 5.100-.4 8.400-1.400-2.700 5.200-7.700 5.600-10.300 8.300C17.700 20.700 16.900 23 16 28z"/>',
  send: '<path d="M16 20V4M10 9.500 16 3.500l6 6M9 14H6v14h20V14h-3"/>',
  version: '<rect x="4" y="6" width="24" height="20" rx="3"/><path d="M4 12h24M13 12v14"/>',
  about: '<circle cx="16" cy="16" r="12.500"/><path d="M16 14.500v8M16 9.500v.5"/>',
};
const icon = (name) => `<svg viewBox="0 0 32 32" aria-hidden="true">${ICONS[name]}</svg>`;

export async function render(page) {
  page.dataset.title = "More";
  const row = (where, name, words) => `<li><a href="#/${where}">${icon(where)}<span><strong>${name}</strong><span>${words}</span></span></a></li>`;
  page.innerHTML = `<div class="quick-head"><h1>More</h1></div>
    <ul class="panel more-list">
      ${row("tracking", "My Sightings", "Your list, map, summary and backup")}
      ${row("map", "Coast Map", "Past sightings along this coast, by month")}
      ${row("global", "Global", "Where 14 species are recorded worldwide")}
      ${row("whales", "Whales", "Viewing details and facts")}
      ${row("send", "Send to my other device", "Share this log, or receive another")}
      <li><button type="button" class="version">${icon("version")}<span>${full()
    ? "<strong>Simple version</strong><span>Return to the short screens made for a phone</span>"
    : `<strong>Full version</strong><span>Show the complete This Week and Personal Tracking screens on this ${DEVICE}</span>`}</span></button></li>
      ${row("about", "About", "Sources, limits and credits")}
    </ul>`;
  page.querySelector(".version").addEventListener("click", () => { setFull(!full()); location.hash = "#/week"; });
}
