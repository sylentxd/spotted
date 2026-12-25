/* Spotted (spotted.sylent.eu): background.js
   A random World of Tanks screenshot beside the search on the home page (css/styles.css, .backdrop):
   js/app.js calls showBackdrop() there, so no other page loads one. Never the same one twice in a row in this browser.
   The pictures are web-sized copies in assets/bg/ (made from the originals in assets/background/):
   add a new one there and to this list. (wte1002 is left out on purpose: its red banners.) */

(() => {
  "use strict";

  const PICTURES = [
    "amx50b", "ares-90c-3", "borat2", "borat3", "borat66", "bz-75", "bzt", "charfutur", "chieftain",
    "coccodrillo", "cs63", "cs632", "e100", "e50m", "elc4", "grille-15-6k-ultrawide-1", "hurrikan-1",
    "hurrikan-2", "leo1", "leo3", "maus2", "prototipo6", "rambo2", "rambo3", "rhm-panzerwagen",
    "rhmpanzerwagen", "sfac1", "strv2", "strv4", "t110e5-2", "taschenratte-comic", "tigerii",
    "wte1003",
  ];
  const LAST_KEY = "spotted.background";

  const base = document.currentScript.src;

  window.showBackdrop = () => {
    if (document.querySelector(".backdrop")) return;   // already there: css shows it on the home page only
    let last = "";
    try { last = localStorage.getItem(LAST_KEY) || ""; } catch { /* fine */ }
    const choices = PICTURES.filter((name) => name !== last);
    const name = choices[Math.floor(Math.random() * choices.length)];
    try { localStorage.setItem(LAST_KEY, name); } catch { /* fine */ }

    // From the site's top folder (this file's ../), so it works wherever the site is.
    const src = new URL(`../assets/bg/${name}.webp`, base).href;
    const backdrop = document.createElement("div");
    backdrop.className = "backdrop";
    backdrop.setAttribute("aria-hidden", "true");
    document.body.prepend(backdrop);
    // Fades in once it's loaded, rather than drawing in strips.
    const image = new Image();
    image.onload = () => {
      backdrop.style.backgroundImage = `url("${src}")`;
      backdrop.classList.add("backdrop--in");
    };
    image.src = src;
  };
})();
