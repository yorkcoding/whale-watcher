// Runs before the page is drawn. The opening screen shows once per launch.
// It is timed in CSS, so it always clears, even if a photo or script fails.
(function () {
  var root = document.documentElement;
  try {
    if (sessionStorage.getItem("opened")) root.classList.add("opened");
    else sessionStorage.setItem("opened", "yes");
  } catch (e) { /* private browsing: show it each time */ }

  // Phones get their own layout, either way up. Every iPad is at least 744 points across its shorter side.
  if (Math.min(screen.width, screen.height) < 600) {
    root.classList.add("phone");
    try { if (localStorage.getItem("phone-version") === "full") root.classList.add("full"); } catch (e) { /* the simple version */ }
    // Follow the iPhone's own text size setting. Its usual size is 17.
    var textSize = function () {
      if (!window.CSS || !CSS.supports("-webkit-touch-callout", "none")) return;
      var probe = document.createElement("i");
      probe.style.cssText = "font:-apple-system-body;position:absolute;visibility:hidden";
      root.appendChild(probe);
      var size = parseFloat(getComputedStyle(probe).fontSize) || 17;
      probe.remove();
      root.style.fontSize = Math.min(1.4, Math.max(1, size / 17)) * 100 + "%";
    };
    textSize();
    document.addEventListener("visibilitychange", function () { if (!document.hidden) textSize(); });
  }
  document.addEventListener("visibilitychange", function () {
    root.classList.toggle("asleep", document.hidden);
  });
})();
