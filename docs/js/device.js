// Which layout this device gets. launch.js decides before the page is drawn, from the size of the screen itself,
// so an iPad sharing its screen with another app still gets the iPad layout.
const root = document.documentElement;

export const phone = root.classList.contains("phone");
export const DEVICE = phone ? "iPhone" : "iPad";

/** True when a phone has been set to show the complete This Week and Personal Tracking screens. */
export const full = () => root.classList.contains("full");
export function setFull(on) {
  root.classList.toggle("full", on);
  try { if (on) localStorage.setItem("phone-version", "full"); else localStorage.removeItem("phone-version"); } catch { /* it still changes until the app closes */ }
}

/** Keeps track of the on-screen keyboard, so nothing fixed to the bottom of the screen ends up behind it. Returns a way to stop. */
export function watchKeyboard(changed) {
  const seen = window.visualViewport;
  if (!seen) return () => {};
  const fit = () => {
    const covered = seen.scale > 1.05 ? 0 : Math.round(root.clientHeight - seen.height - seen.offsetTop);
    const up = covered > 100;                        // anything smaller is the browser's own toolbar
    root.style.setProperty("--keyboard", `${up ? covered : 0}px`);
    root.classList.toggle("typing", up);
    changed?.(up);
  };
  seen.addEventListener("resize", fit);
  seen.addEventListener("scroll", fit);
  fit();
  return () => {
    seen.removeEventListener("resize", fit);
    seen.removeEventListener("scroll", fit);
    root.style.removeProperty("--keyboard");
    root.classList.remove("typing");
  };
}
