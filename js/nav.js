/* Spotted (spotted.sylent.eu): nav.js
   The menu of subpages, the same on every page: a bar across the top with the logo, then every page
   as an icon with its name beside it. Included right after <header class="navbar" id="navbar">,
   so it's there before the page shows. A page that isn't built
   yet (no ready: true) shows dimmed with [WIP] after its name and isn't a link. Stats and the clan
   are js/app.js's (data-nav: no reload there). */

(() => {
  "use strict";

  // Icons: 24×24, drawn with lines (stroke), in the text's colour.
  const ICONS = {
    stats: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    clan: '<path d="M12 2.5 4 5.5v6c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10v-6z"/><path d="m9 12 2 2 4-4"/>',
    spin: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M12 3v7M12 14v7M3 12h7M14 12h7"/>',
    marks: '<path d="m6 20 3-16M11 20l3-16M16 20l3-16"/>',
    compare: '<rect x="3" y="4" width="7" height="16" rx="1"/><rect x="14" y="4" width="7" height="16" rx="1"/>',
    wrapped: '<rect x="3" y="8" width="18" height="13" rx="1"/><path d="M12 8v13M3 12h18M12 8S10.5 3 8 3a2.5 2.5 0 0 0 0 5M12 8s1.5-5 4-5a2.5 2.5 0 0 1 0 5"/>',
    milestones: '<path d="M5 21V4M5 4h12l-2.5 4L17 12H5"/>',
    out: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  };

  // href: from the site's top folder.
  const PAGES = [
    { id: "stats", name: "Stats", href: "/", ready: true, nav: true },
    // On the right, by sylent.eu.
    { id: "clan", name: "Our Clan", href: "https://dopamine.sylent.eu/", ready: true, right: true, title: "Dopamine [D4ME], our clan's own site" },
    { id: "spin", name: "Spin", href: "/spin/", ready: true },
    { id: "marks", name: "Marks", href: "/marks/", ready: true },
    { id: "compare", name: "Compare", href: "/compare/", ready: true },
    { id: "wrapped", name: "Wrapped", href: "/wrapped/", ready: true },
    { id: "milestones", name: "Milestones", href: "/milestones/", ready: true },
  ];

  // Every address from the site's top folder (this file's ../), so the menu and logo work wherever the
  // site is: spotted.sylent.eu, a local server, or opened straight from disk (file://, which shows a
  // folder's list of files instead of its index.html, hence the explicit index.html there).
  const root = new URL("../", document.currentScript.src);
  const page = (path) => {
    const url = new URL(path, root);
    if (url.protocol === "file:" && url.pathname.endsWith("/")) url.pathname += "index.html";
    return url.href;
  };

  const bar = document.getElementById("navbar");
  if (!bar) return;
  const make = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  };
  const icon = (id) => `<svg class="nav-icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none"
    stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[id]}</svg>`;

  const panel = make("div", "navbar-panel");

  const brand = make("a", "nav-brand");
  brand.href = page("");
  brand.dataset.nav = "";   // on the main page (js/app.js): back to the search without a reload
  brand.innerHTML = `<img class="nav-logo" src="${new URL("assets/logo.webp", root).href}" width="720" height="388" alt="Spotted">`;

  const nav = make("nav", "nav-items");
  nav.setAttribute("aria-label", "Pages");
  const here = location.href.split(/[?#]/)[0].replace(/index\.html$/, "");
  const right = make("div", "nav-right");
  for (const item of PAGES) {
    const href = /^https?:/.test(item.href) ? item.href : page(item.href.replace(/^\//, ""));
    const link = make(item.ready ? "a" : "span", `nav-item${item.ready ? "" : " nav-item--wip"}`);
    link.dataset.page = item.id;
    if (item.ready) link.href = href;
    if (item.title) link.title = item.title;
    if (item.nav) link.dataset.nav = "";
    // Lit on its own page (the clan and Stats: js/app.js sets that, they share a folder).
    if (item.ready && !item.nav && here.startsWith(href.replace(/index\.html$/, ""))) link.setAttribute("aria-current", "page");
    link.innerHTML = icon(item.id);
    link.appendChild(make("span", "nav-name", item.name));
    // The red line under the page you're on (shown only there, css): it slides to the next page's item.
    if (item.ready) link.appendChild(make("span", "nav-line"));
    if (!item.ready) {
      link.title = `${item.name}: work in progress`;
      link.appendChild(make("span", "nav-wip", "[WIP]"));
    }
    // A thin line between the finished pages and the ones still being built.
    if (!item.ready && !nav.querySelector(".nav-sep")) nav.appendChild(make("span", "nav-sep"));
    (item.right ? right : nav).appendChild(link);
  }

  const out = make("a", "nav-item nav-item--out");
  out.href = "https://sylent.eu/";
  out.innerHTML = icon("out");
  out.appendChild(make("span", "nav-name", "sylent.eu"));

  right.appendChild(out);
  panel.append(brand, nav, right);
  bar.appendChild(panel);

  // The red line slides to the new page: clicking another page's item keeps where the line was (in
  // this tab, for a few seconds); the next page starts its line there and moves it into place. Works in
  // every browser (no view transitions). The Stats page lights its item later (js/app.js), so the move
  // waits for the page's scripts; until then the line is hidden, so it doesn't jump.
  const LINE_KEY = "spotted.navLine";
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const lineBox = (line) => {
    const box = line.getBoundingClientRect();
    const barBox = bar.getBoundingClientRect();
    return { left: box.left - barBox.left, width: box.width };
  };
  panel.addEventListener("click", (event) => {
    const link = event.target.closest("a.nav-item");
    const line = bar.querySelector('[aria-current="page"] .nav-line');
    const elsewhere = new URL(link?.href ?? location.href).origin !== location.origin;   // Our Clan, sylent.eu
    if (!link || !line || elsewhere || link.getAttribute("aria-current") === "page") return;
    try { sessionStorage.setItem(LINE_KEY, JSON.stringify({ ...lineBox(line), at: Date.now() })); } catch { /* fine */ }
  });
  let from = null;
  try {
    from = JSON.parse(sessionStorage.getItem(LINE_KEY));
    sessionStorage.removeItem(LINE_KEY);
  } catch { /* none */ }
  if (from && !calm && Date.now() - from.at < 5000) {
    bar.classList.add("is-arriving");
    const slide = () => {
      bar.classList.remove("is-arriving");
      const line = bar.querySelector('[aria-current="page"] .nav-line');
      if (!line) return;
      const to = lineBox(line);
      if (!to.width || (Math.abs(to.left - from.left) < 1 && Math.abs(to.width - from.width) < 1)) return;
      line.style.transform = `translateX(${from.left - to.left}px) scaleX(${from.width / to.width})`;
      line.getBoundingClientRect();   // start there…
      line.classList.add("is-sliding");
      line.style.transform = "";     // …and move into place
      line.addEventListener("transitionend", () => line.classList.remove("is-sliding"), { once: true });
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", slide, { once: true });
    else slide();
  }

  // Status lines that say "Loading …" (they end in "…") get the little driving tank (css: .is-loading).
  const statuses = new MutationObserver(() => {
    for (const line of document.querySelectorAll(".page-status, .spin-status")) {
      line.classList.toggle("is-loading", line.textContent.trim().endsWith("…"));
    }
  });
  statuses.observe(document.documentElement, { childList: true, subtree: true, characterData: true });

  // "Stats" opens the player looked up last anywhere on Spotted (shared by every page), not the search.
  const stats = nav.querySelector('[data-page="stats"]');
  const syncStats = () => {
    let name = "";
    try { name = JSON.parse(localStorage.getItem("wot.recent"))?.[0]?.nickname ?? ""; } catch { /* none */ }
    stats.href = /^[\w-]{3,24}$/.test(name) ? `${page("")}?player=${encodeURIComponent(name)}` : page("");
  };
  if (stats) {
    syncStats();
    // Again just before it's followed: the player may have changed on this page since.
    for (const type of ["pointerdown", "focus", "mouseenter"]) stats.addEventListener(type, syncStats);
    window.addEventListener("storage", (event) => { if (event.key === "wot.recent") syncStats(); });
  }
})();
