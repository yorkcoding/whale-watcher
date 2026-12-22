// Phones: a map's filters and views sit behind one Filters button, in a panel that opens from the bottom.
const CLOSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg>';

/** Moves the given parts, as [heading, element] pairs, into the panel. Returns ways to close it and to say what is showing. */
export function filterPanel(box, parts) {
  box.insertAdjacentHTML("beforeend", `<div class="map-bar"><p class="showing" role="status"></p>
      <button type="button" class="open-options" aria-expanded="false" aria-controls="options"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.600"/><circle cx="8" cy="17" r="2.600"/></svg>Filters</button></div>
    <div class="options-shade" hidden></div>
    <aside class="options" id="options" aria-label="Filters" inert><header><h2>Filters</h2><button type="button" class="close-options" aria-label="Close filters">${CLOSE}</button></header><div class="options-body"></div></aside>`);
  const [button, shade, panel] = [".open-options", ".options-shade", ".options"].map((q) => box.querySelector(q));
  const body = panel.querySelector(".options-body");
  parts.forEach(([heading, part]) => {
    if (heading) { const h = document.createElement("h3"); h.textContent = heading; body.append(h); }
    body.append(part);
  });
  function set(on) {
    if (panel.classList.contains("open") === on) return;
    panel.classList.toggle("open", on);
    panel.inert = !on;
    shade.hidden = !on;
    button.setAttribute("aria-expanded", on);
    (on ? panel.querySelector(".close-options") : button).focus({ preventScroll: true });
  }
  button.addEventListener("click", () => set(true));
  shade.addEventListener("click", () => set(false));
  panel.querySelector(".close-options").addEventListener("click", () => set(false));
  panel.addEventListener("keydown", (e) => { if (e.key === "Escape") set(false); });
  return { close: () => set(false), say: (text) => { box.querySelector(".showing").textContent = text; } };
}
