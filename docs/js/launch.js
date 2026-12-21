// Runs before the page is drawn. The opening screen shows once per launch.
// It is timed in CSS, so it always clears, even if a photo or script fails.
(function () {
  var root = document.documentElement;
  try {
    if (sessionStorage.getItem("opened")) root.classList.add("opened");
    else sessionStorage.setItem("opened", "yes");
  } catch (e) { /* private browsing: show it each time */ }
  document.addEventListener("visibilitychange", function () {
    root.classList.toggle("asleep", document.hidden);
  });
})();
