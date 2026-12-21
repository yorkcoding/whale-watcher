// About: what the data is, what it isn't, and who to thank.
import { esc, link, loadAll, photo, photoCredit, sightingDate } from "./data.js";

export async function render(page) {
  const [book, seasons, week, credits, sources, report] = await loadAll("whales", "seasons", "week", "credits", "sources", "report");
  const t = report.total;
  const n = (x) => x.toLocaleString("en-US");
  const facts = [...new Map([...Object.values(book.sources), ...Object.values(seasons.species).flatMap((s) => s.sources), week.spots_source]
    .map((s) => [s.url, s])).values()].sort((a, b) => a.title.localeCompare(b.title));

  page.dataset.title = "About";
  page.classList.add("about");
  page.innerHTML = `
    <div class="page-title"><h1>About this guide</h1><p>Where the sightings, photos and facts come from</p></div>
    <section class="panel"><h2>The sightings</h2>
      <p>Every dot on the map is a real report from a real day, shared through GBIF, a free worldwide library of nature records. Some come from whale watchers with cameras. Others come from scientists on ships and in small planes, going back to 1970.</p>
      <p>We began with ${n(t.raw)} records for this stretch of sea. We set aside whales that were not alive, museum pieces and satellite tag summaries, then counted several reports of the same kind of whale, close together on the same day, as one. That left ${n(t.sightings)} sightings, and ${n(t.mapped)} of them had a clear enough position to draw.</p>
      <p>The records were gathered on ${sightingDate(sources.built)}.</p>
    </section>
    <section class="panel"><h2>What the dots can't tell you</h2>
      <p>People report whales where people go. A busy patch may simply be near a harbor, and an empty patch may be a place no one looked. More dots in a month can mean more boats, not more whales.</p>
      <p>All years are combined, so the map is not a picture of today. ${n(t.left_off_vague)} sightings are missing from it because their position was only given to within several miles. Some dots are marked as an approximate location for a similar reason.</p>
      <p>Fin whales, minke whales and orcas have only a few records here, too few to show a season.</p>
    </section>
    <section class="panel"><h2>The season ratings</h2>
      <p>Peak, Good, Possible and Rare combine these sightings with seasons published by NOAA and by whale watching groups on this coast. They describe a usual year. Whales make their own plans, so a rating is never a promise.</p>
    </section>
    <section class="panel"><h2>The map</h2>
      <p>The shoreline is drawn from the ${link(sources.shoreline.url, sources.shoreline.title)} (public domain). Town positions come from the U.S. Geological Survey's Geographic Names Information System. The hills are shaded from ${link("https://registry.opendata.aws/terrain-tiles/", "Terrain Tiles")}, using 3DEP, SRTM and GMTED2010 terrain data courtesy of the U.S. Geological Survey and ETOPO1 data from NOAA.</p>
      <p>The changing blues of the sea are decoration. They do not show real depth.</p>
    </section>
    <section class="panel"><h2>Photos</h2>
      <ul>${credits.photos.map((c) => `<li class="credit-row"><div class="thumb">${photo(c, { small: true })}</div>
        <div>${c.id === "opening" ? "Opening screen" : esc(book.whales[c.species].name)}<small>${photoCredit(c)}. ${esc(c.changes)}.</small></div></li>`).join("")}</ul>
    </section>
    <section class="panel"><h2>Facts and places</h2><ul>${facts.map((s) => `<li>${link(s.url, s.title)}</li>`).join("")}</ul></section>
    <section class="panel"><h2>Sighting records</h2>
      <p>${link(sources.gbif.url, sources.gbif.citation)}</p>
      <p>Each sighting in the map's lists links to its own record, where the observer is credited. The datasets are:</p>
      <details><summary>Show all ${sources.datasets.length} datasets</summary>
      <ul>${sources.datasets.map((d) => `<li>${link(d.url, d.title)}<small>${esc(d.citation)} License: ${esc(d.license)}.</small></li>`).join("")}</ul></details>
    </section>
    <section class="panel"><h2>Lettering</h2><p>Set in Libre Caslon and Atkinson Hyperlegible, both shared under the SIL Open Font License.</p></section>`;
}
