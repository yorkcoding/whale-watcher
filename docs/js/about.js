// About: where the data comes from, what it cannot show, and the credits.
import { esc, link, loadAll, photo, photoCredit, sightingDate } from "./data.js";

const PROVIDERS = "DWD, ECMWF, NOAA NCEP, the Canadian Meteorological Centre, Météo-France, JMA, MET Norway, CMA, the Australian Bureau of Meteorology, KNMI, DMI, the UK Met Office, ItaliaMeteo-ARPAE, MeteoSwiss and the Copernicus Marine Service";
const license = (code) => (/^(by|by-nc)\//.test(code) ? `CC ${code.toUpperCase().replace("/", " ")}` : /zero|cc0/i.test(code) ? "CC0 1.0" : code);

export async function render(page) {
  const [book, seasons, credits, sources, report, grid, sets, plates, spots] = await loadAll("whales", "seasons", "credits", "sources", "report", "global", "global-datasets", "sideviews", "destinations");
  const t = report.total;
  const n = (x) => x.toLocaleString("en-US");
  const everyone = [...book.order, ...book.world];
  const shown = everyone.reduce((sum, id) => sum + grid.report[id].shown, 0);
  const byTitle = (list) => [...new Map(list.map((s) => [s.url, s])).values()].sort((a, b) => a.title.localeCompare(b.title));
  const facts = byTitle([...Object.values(book.sources), ...Object.values(seasons.species).flatMap((s) => s.sources)]);
  const places = byTitle(spots.places.flatMap((d) => d.sources));
  const list = (some) => `<ul>${some.map((s) => `<li>${link(s.url, s.title)}</li>`).join("")}</ul>`;

  page.dataset.title = "About";
  page.classList.add("about");
  page.innerHTML = `
    <div class="page-title"><h1>About this guide</h1><p>Data sources, limits and credits</p></div>
    <section class="panel"><h2>Central Coast sightings</h2>
      <p>Each dot on the Coast Map is a dated report shared through GBIF, the Global Biodiversity Information Facility. Some come from whale watchers, others from scientific surveys by ship and aircraft. The earliest are from 1970.</p>
      <p>The map began with ${n(t.raw)} records for this stretch of coast. Dead animals, museum specimens and satellite tag summaries were removed. Reports of the same species, close together on the same day, were then counted as one. That left ${n(t.sightings)} sightings, and ${n(t.mapped)} of them had a position precise enough to draw. The records were gathered on ${sightingDate(sources.built)}.</p>
      <p>People report whales where people go. A dense area may simply be near a harbor, and an empty area may never have been surveyed. All years are combined, so the map does not show current conditions. ${n(t.left_off_vague)} sightings are left off because their position was given only to within several miles. Fin whales, minke whales and orcas have too few records here to show a season.</p>
    </section>
    <section class="panel"><h2>Season ratings</h2>
      <p>Peak, Good, Possible, Uncommon and Rare combine these sightings with seasons published by NOAA and by whale watching organizations on this coast. They describe a typical year and are not a prediction. When two species have the same rating, This Week lists the one with more local sightings for that month first.</p>
    </section>
    <section class="panel"><h2>Best days ahead</h2>
      <p>${link("https://open-meteo.com/", "Weather data by Open-Meteo.com")}, under the ${link("https://creativecommons.org/licenses/by/4.0/", "CC BY 4.0")} license. Open-Meteo combines models from ${PROVIDERS}. The averages and ratings are worked out in this app.</p>
      <p>The forecast is for one point in the water off each location, so conditions in a sheltered bay or farther offshore can differ. It rates how easy it is to see whales, not whether whales will be present. Not for boating safety.</p>
    </section>
    <section class="panel"><h2>Global records</h2>
      <p>The Global map shows ${n(shown)} GBIF records of people observing whales, for 14 species, added up in squares of about ${Math.round(grid.cell * 10) / 10} degrees. They were gathered on ${sightingDate(grid.built)}. These are records, not numbers of whales.</p>
      <p>Records without a position, records GBIF has marked as having a location problem, and squares entirely on land are left out. Records with no month appear only under All year. Unlike the Coast Map, repeat records have not been combined, and a few records may be wrong.</p>
      <table class="tally"><thead><tr><th scope="col">Species</th><th scope="col">Records shown</th></tr></thead><tbody>${everyone.map((id) => `<tr><th scope="row">${esc(book.whales[id].name)}</th><td>${n(grid.report[id].shown)}</td></tr>`).join("")}</tbody></table>
      <p>${link("https://www.gbif.org/occurrence/search", sets.citation)} Records are shared under CC0, CC BY and CC BY-NC licenses. CC BY-NC allows non-commercial use only, and this guide is non-commercial.</p>
      <details class="datasets"><summary>Show all ${n(sets.datasets.length)} datasets</summary><ul></ul></details>
    </section>
    <section class="panel"><h2>Personal Tracking</h2>
      <p>Your sightings are stored only on this device. They leave it only in a file that you choose to back up or send to your other device. Deleting the app or clearing Safari’s website data may erase them, so keep a backup file somewhere else.</p>
      <p>On an iPhone, “Use my location” finds the nearest listed place. This happens on the device, only when you tap the button, and your exact position is not saved or sent.</p>
    </section>
    <section class="panel"><h2>Maps</h2>
      <p>The Central Coast shoreline is drawn from the ${link(sources.shoreline.url, sources.shoreline.title)} (public domain). Town positions come from the U.S. Geological Survey’s Geographic Names Information System. The hills are shaded from ${link("https://registry.opendata.aws/terrain-tiles/", "Terrain Tiles")}, using 3DEP, SRTM and GMTED2010 terrain data courtesy of the U.S. Geological Survey and ETOPO1 data from NOAA. The blues of the sea on this map are decorative and do not show depth.</p>
      <p>World land, relief, ocean floor and city positions are from ${link("https://www.naturalearthdata.com/", "Natural Earth")} (public domain).</p>
    </section>
    <section class="panel"><h2>Whale illustrations</h2>
      <p>The side views on This Week are by ${esc(plates.author)}, from ${esc(plates.work)}. Scans: ${esc(plates.scan)}. Public domain. ${esc(plates.changes)}.</p>
      <ul>${plates.plates.map((p) => `<li>${link(p.source, (p.title.match(/Plate [IVXL]+/) || [p.title])[0])}</li>`).join("")}</ul>
    </section>
    <section class="panel"><h2>Photos</h2>
      <ul>${credits.photos.map((c) => `<li class="credit-row"><div class="thumb">${photo(c, { small: true })}</div>
        <div>${c.id === "opening" ? "Opening screen" : esc(book.whales[c.species].name)}<small>${photoCredit(c)}. ${esc(c.changes)}.</small></div></li>`).join("")}</ul>
    </section>
    <section class="panel"><h2>Facts and seasons</h2>${list(facts)}</section>
    <section class="panel"><h2>Whale watching destinations</h2>
      <p>The months are those given by each source. Local conditions and tour dates change, so check before traveling.</p>${list(places)}</section>
    <section class="panel"><h2>Central Coast sighting records</h2>
      <p>${link(sources.gbif.url, sources.gbif.citation)}</p>
      <p>Each sighting listed on the Coast Map links to its own record, where the observer is credited.</p>
      <details><summary>Show all ${sources.datasets.length} datasets</summary>
      <ul>${sources.datasets.map((d) => `<li>${link(d.url, d.title)}<small>${esc(d.citation)} License: ${esc(d.license)}.</small></li>`).join("")}</ul></details>
    </section>
    <section class="panel"><h2>Lettering</h2><p>Set in Libre Caslon and Atkinson Hyperlegible, both shared under the SIL Open Font License.</p></section>`;

  // A long list, so it is only written out when it is opened.
  const long = page.querySelector(".datasets");
  long.addEventListener("toggle", () => {
    const ul = long.querySelector("ul");
    if (long.open && !ul.children.length) ul.innerHTML = sets.datasets.map((d) => `<li>${link(`https://www.gbif.org/dataset/${d.key}`, d.title)}<small>${n(d.records)} ${d.records === 1 ? "record" : "records"}. License: ${esc(license(d.license))}.</small></li>`).join("");
  });
}
