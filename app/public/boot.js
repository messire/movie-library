// Runs before the app bundle: paints the last theme's background and sets the stored appearance
// attributes, so a dark theme does not flash white on start. Never throws.
(function () {
  try {
    var raw = window.localStorage.getItem("ml.boot.v1");
    if (!raw) return;
    var b = JSON.parse(raw);
    var root = document.documentElement;
    var id = /^[a-z][a-z0-9-]*$/;
    if (typeof b.theme === "string" && id.test(b.theme)) root.setAttribute("data-theme", b.theme);
    if (typeof b.layout === "string" && id.test(b.layout)) root.setAttribute("data-layout", b.layout);
    if (b.density === "compact" || b.density === "standard") root.setAttribute("data-density", b.density);
    if (b.motion === "on" || b.motion === "off") root.setAttribute("data-motion", b.motion);
    if (b.scheme === "dark" || b.scheme === "light") root.style.colorScheme = b.scheme;
    if (typeof b.bg === "string" && /^#[0-9a-f]{3,8}$/i.test(b.bg)) root.style.background = b.bg;
    if (typeof b.text === "string" && /^#[0-9a-f]{3,8}$/i.test(b.text)) root.style.color = b.text;
  } catch (e) {
    /* storage unavailable: defaults apply */
  }
})();
